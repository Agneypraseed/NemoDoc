import { readFile } from "node:fs/promises";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chunks } from "../server/semantic.ts";
import "dotenv/config";
import { z } from "zod";
import { modelEnvironment } from "../server/model-environment.ts";
import { providerJSON, SettingsStore } from "../server/settings.ts";
import { Client } from "pg";
import { modelChoices, modelText } from "../server/model-transport.ts";

const settings = new SettingsStore(
    modelEnvironment(process.env),
    path.resolve(process.env.NEMODOC_DATA_DIR || "data", "settings.json"),
).value;

const model = settings.embeddingModel;
if (!model) throw new Error("Save an embedding model in NemoDoc first.");

const embeddingResponse = z.object({
    data: z.tuple([z.object({ embedding: z.array(z.number().finite()).min(1) })]),
});

async function embed(text: string): Promise<number[]> {
    const url = `${settings.embeddingBaseUrl.replace(/\/$/, "")}/embeddings`;
    const response = await providerJSON(
        fetch,
        url,
        { model, input: [text], encoding_format: "float" },
        settings,
        undefined,
        "embedding",
    );
    return embeddingResponse.parse(response).data[0].embedding;
}

const fonts = path.resolve("node_modules/pdfjs-dist/standard_fonts");
const task = getDocument({
    data: new Uint8Array(await readFile("output/travel-policy.pdf")),
    standardFontDataUrl: fonts.replaceAll("\\", "/") + "/",
});

try {
    const pdf = await task.promise;
    const pages: string[] = [];

    for (let page = 1; page <= pdf.numPages; page++) {
        const { items } = await (await pdf.getPage(page)).getTextContent();
        pages.push(
            items
                .map((item) => ("str" in item ? item.str : ""))
                .join(" ")
                .trim(),
        );
    }

    const passages = chunks([{ id: "travel-policy", name: "Travel Policy", pages }]);
    console.table(passages.map(({ page, text }) => ({ page, text })));
    const indexed = await Promise.all(
        passages.map(async (passage) => ({
            ...passage,
            embedding: await embed(passage.text),
        })),
    );

    console.table(indexed.map(({ page, embedding }) => ({ page, dimensions: embedding.length })));

    const connectionString = process.env.RAG_LAB_DATABASE_URL;
    if (!connectionString) throw new Error("Set RAG_LAB_DATABASE_URL first.");

    const question = "How long should I keep receipts?";
    const queryVector = await embed(question);

    const db = new Client({ connectionString });
    await db.connect();

    let evidence: { page: number; body: string } | undefined;

    try {
        await db.query("BEGIN");

        for (const chunk of indexed) {
            await db.query(
                `INSERT INTO rag_chunks (document_id, model, chunk_id, page, body, embedding)
       VALUES ($1, $2, $3, $4, $5, $6::vector)
       ON CONFLICT (document_id, model, chunk_id) DO UPDATE
       SET page = EXCLUDED.page,
           body = EXCLUDED.body,
           embedding = EXCLUDED.embedding`,
                [chunk.sourceId, model, chunk.id, chunk.page, chunk.text, JSON.stringify(chunk.embedding)],
            );
        }

        const { rows } = await db.query<{ page: number; body: string; distance: number }>(
            `SELECT page, body, embedding <=> $3::vector AS distance
   FROM rag_chunks
   WHERE document_id = $1 AND model = $2
   ORDER BY distance, chunk_id
   LIMIT 1`,
            ["travel-policy", model, JSON.stringify(queryVector)],
        );

        console.table(rows);
        evidence = rows[0];

        await db.query("COMMIT");
    } catch (error) {
        await db.query("ROLLBACK");
        throw error;
    } finally {
        await db.end();
    }
    if (!evidence) throw new Error("No matching passage was found.");

    const response = await providerJSON(
        fetch,
        `${settings.baseUrl.replace(/\/$/, "")}/chat/completions`,
        {
            model: settings.model,
            max_tokens: 512,
            messages: [
                {
                    role: "system",
                    content:
                        "Answer using only the supplied excerpt. Cite it as [1]. If it does not support an answer, say there is insufficient evidence.",
                },
                {
                    role: "user",
                    content: `Question: ${question}\n\n[1] Travel Policy, page ${evidence.page}\n${evidence.body}`,
                },
            ],
        },
        settings,
    );

    const answer = modelText(modelChoices(response)[0])?.trim();
    if (!answer) throw new Error("Nemotron returned no answer text.");

    console.log(answer);
    console.log(`[1] Travel Policy, page ${evidence.page}`);
} finally {
    await task.destroy();
}
