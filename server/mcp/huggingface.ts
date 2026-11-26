import type { Client } from "@modelcontextprotocol/client";
import { z } from "zod";
import type {
  McpEvidenceItem,
  McpResearchResult,
  McpTool,
} from "../../src/mcp-types.ts";

export const hubEndpoint = "https://huggingface.co/mcp";
const segment = "[A-Za-z0-9][A-Za-z0-9_.-]{0,95}";
const modelId = z
  .string()
  .regex(new RegExp("^" + segment + "/" + segment + "$"));
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const metricRecord = z.object({
  dataset: z.object({
    name: z.string().min(1).max(240),
    config: z.string().max(90),
    split: z.string().min(1).max(60),
    revision: z.string().max(100).optional(),
  }),
  task: z.object({ type: z.string() }),
  metrics: z.array(z.unknown()),
});
function retrievalBenchmarks(index: unknown) {
  type Metadata = NonNullable<McpEvidenceItem["hubMetadata"]>;
  const scores: NonNullable<Metadata["benchmarkResults"]> = [];
  for (const model of z
    .array(z.object({ results: z.array(z.unknown()).optional() }))
    .safeParse(index).data ?? []) {
    for (const value of model.results ?? []) {
      const record = metricRecord.safeParse(value).data;
      if (!record || !/retrieval/i.test(record.task.type)) continue;
      const { config, split, name, revision } = record.dataset;
      // A dataset's default configuration is not a language. Accept explicit
      // language codes or cross-language script pairs without guessing from titles.
      if (
        !/^[a-z]{2}(?:[-_][A-Za-z]{2,4})?$|^[a-z]{3}_[A-Z][a-z]{3}(?:-[a-z]{3}_[A-Z][a-z]{3})?$/.test(
          config,
        )
      )
        continue;
      const metrics = record.metrics
        .map(
          (m) =>
            z
              .object({
                type: z.string().min(1).max(80),
                value: z.number().finite(),
              })
              .safeParse(m).data,
        )
        .filter((m) => m !== undefined);
      const metric =
        metrics.find((m) => /^ndcg[_@-](?:at[_-]?)?10$/i.test(m.type)) ??
        metrics[0];
      if (!metric) continue;
      scores.push({
        benchmark:
          revision && revision !== "None" ? name + " @ " + revision : name,
        language: config,
        split,
        metric: metric.type,
        value: metric.value,
      });
      if (scores.length === 6) return scores;
    }
  }
  return scores;
}
function shortStrings(raw: unknown, limit: number) {
  const values =
    typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  return [
    ...new Set(
      values.filter(
        (v): v is string =>
          typeof v === "string" && v.length > 0 && v.length <= 100,
      ),
    ),
  ].slice(0, limit);
}
const search = z
  .object({
    query: z.string().trim().max(240).default(""),
    tags: z
      .array(z.string().regex(/^[\w][\w.:-]{0,90}$/))
      .max(6)
      .default([]),
    limit: z.number().int().min(1).max(10).default(5),
  })
  .strict();
const discoveryEntry = z.object({
  path: z.string(),
  private: z.boolean().optional(),
  downloads: z.number().optional(),
  likes: z.number().optional(),
  task: z.string().optional(),
});
const taskFilters: [RegExp, string][] = [
  [
    /\b(?:embeddings?|retrieval|semantic search|sentence similarity)\b/i,
    "sentence-similarity",
  ],
  [
    /\b(?:text generation|language modeling|language model)\b/i,
    "text-generation",
  ],
  [/\bimage classification\b/i, "image-classification"],
  [
    /\b(?:speech recognition|speech to text)\b/i,
    "automatic-speech-recognition",
  ],
  [/\btranslation\b/i, "translation"],
  [/\btext classification\b/i, "text-classification"],
];
const names = new Intl.DisplayNames(["en"], { type: "language" });
const languageTags = [
  "ar",
  "de",
  "en",
  "es",
  "fr",
  "hi",
  "it",
  "ja",
  "ko",
  "nl",
  "pl",
  "pt",
  "ru",
  "sv",
  "tr",
  "uk",
  "vi",
  "zh",
].map((code) => ({ code, name: names.of(code)!.toLowerCase() }));
const read = z
  .object({
    modelId,
    offset: z.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();
export const hfTools: McpTool[] = [
  {
    name: "search_models",
    description:
      "Discover public model IDs. Use a short repository-name fragment (such as multilingual-e5), or supply Hub tags with no query (e.g. sentence-similarity plus language codes). Natural-language requests can match a task or language filter. If a search is empty, shorten the name or change tags. Read each selected modelId using read_model_card.",
    inputSchema: z.toJSONSchema(search, {
      io: "input",
    }) as McpTool["inputSchema"],
  },
  {
    name: "read_model_card",
    description:
      "Open the original README.md and available Hub metadata at an automatically verified commit. Supply the exact discovered modelId (owner/name). Optional offset selects a later card excerpt. Use the returned license and parameter count as recorded, keeping parameter count distinct from file size.",
    inputSchema: z.toJSONSchema(read, {
      io: "input",
    }) as McpTool["inputSchema"],
  },
];

async function filesystem(
  client: Client,
  cmd: "search" | "cat",
  args: string[],
  signal: AbortSignal,
) {
  const response = await client.callTool(
    { name: "hf_fs", arguments: { operations: [{ cmd, args }] } },
    { signal, timeout: 30_000 },
  );
  if (response.isError)
    throw new Error("Hugging Face could not read this Hub resource.");
  let data: unknown = response.structuredContent;
  if (!data) {
    const first = response.content.find((c) => c.type === "text");
    if (first?.type === "text") data = JSON.parse(first.text);
  }
  const parsed = z
    .object({
      results: z
        .array(
          z.object({
            status: z.literal("success"),
            result: z.record(z.string(), z.unknown()),
          }),
        )
        .length(1),
    })
    .parse(data);
  return parsed.results[0].result;
}

export async function hubCall(
  client: Client,
  tool: string,
  input: unknown,
  fetcher: typeof fetch,
  signal: AbortSignal,
  bearer?: string,
): Promise<McpResearchResult> {
  const now = Date.now();
  if (tool === "search_models") {
    const { query, tags, limit } = search.parse(input);
    if (!query && !tags.length)
      throw new Error("Enter a repository name or Hub tags.");
    if (query.startsWith("--")) throw new Error("Enter a model search term.");
    const find = async (term: string, filters: string[]) => {
      const args = [
        "hf://models",
        ...(term ? [term] : []),
        ...filters.flatMap((tag) => ["--tag", tag]),
        "--sort",
        "downloads",
        "--limit",
        String(limit),
      ];
      const result = await filesystem(client, "search", args, signal);
      return z
        .array(discoveryEntry)
        .parse(result.entries)
        .filter((e) => e.private !== true && modelId.safeParse(e.path).success);
    };
    let entries = await find(query, tags);
    if (!entries.length && /\s/.test(query)) {
      const words: string[] = query.toLowerCase().match(/[a-z0-9-]+/g) ?? [];
      const inferred = taskFilters.find(([pattern]) =>
        pattern.test(query),
      )?.[1];
      const filters = [
        ...new Set([
          ...tags,
          ...(inferred ? [inferred] : []),
          ...languageTags
            .filter((l) => words.includes(l.name))
            .map((l) => l.code),
        ]),
      ];
      if (filters.length) entries = await find("", filters);
      else {
        const term = words.find(
          (w) =>
            w.length > 2 &&
            !/^(find|the|models?|for|with|search|open|source|best|using|hugging|face)$/.test(
              w,
            ),
        );
        if (term) entries = await find(term, tags);
      }
    }
    return {
      items: entries.slice(0, limit).map((e) => ({
        entityId: "hf:" + e.path,
        level: "lead",
        title: e.path,
        uri: "hf://models/" + e.path,
        url: "https://huggingface.co/" + e.path,
        text: [
          e.path,
          e.task,
          e.downloads === undefined
            ? undefined
            : "Downloads at discovery: " + e.downloads,
          e.likes === undefined ? undefined : "Likes at discovery: " + e.likes,
        ]
          .filter(Boolean)
          .join(" · "),
        retrievedAt: now,
      })),
    };
  }
  if (tool !== "read_model_card") throw new Error("Unknown Hub research tool.");
  const { modelId: id, offset } = read.parse(input);
  const headers = bearer ? { Authorization: "Bearer " + bearer } : undefined;
  const metadataUrl = "https://huggingface.co/api/models/" + id + "/revision/";
  const metadata = await fetcher(metadataUrl + "main", { headers, signal });
  if (!metadata.ok) throw new Error("Model metadata could not be read.");
  const repo = z
    .object({
      id: modelId,
      sha,
      private: z.literal(false),
      tags: z.array(z.string()).optional(),
      cardData: z
        .object({
          license: z.unknown().optional(),
          language: z.unknown().optional(),
          "model-index": z.unknown().optional(),
        })
        .nullish(),
      safetensors: z
        .object({ total: z.number().int().nonnegative().optional() })
        .nullish(),
    })
    .parse(await metadata.json());
  if (repo.id !== id) throw new Error("Model identity or revision changed.");
  const url =
    "https://huggingface.co/" + id + "/blob/" + repo.sha + "/README.md";
  const raw = await fetcher(
    "https://huggingface.co/" + id + "/raw/" + repo.sha + "/README.md",
    { headers, signal },
  );
  if (!raw.ok) throw new Error("The pinned model card could not be read.");
  const pinned = await raw.text();
  if (!pinned.trim() || offset >= pinned.length)
    throw new Error("No model-card text at this offset.");
  const excerpt = pinned.slice(offset, offset + 9000);
  // hf_fs exposes branch-head text. Verify it against the immutable commit before
  // attributing the returned text to the pinned revision.
  let text = excerpt;
  if (!offset) {
    const head = await filesystem(
      client,
      "cat",
      ["hf://models/" + id + "/README.md", "--max-bytes", "16000"],
      signal,
    );
    if (typeof head.content === "string" && head.content.startsWith(excerpt))
      text = head.content.slice(0, excerpt.length);
  }
  const items: McpResearchResult["items"] = [
    {
      level: "full-text",
      uri: url,
      url,
      revision: repo.sha,
      entityId: "hf:" + id,
      title:
        id +
        " model card" +
        (offset || excerpt.length < pinned.length
          ? ` (characters ${offset + 1}–${offset + excerpt.length} of ${pinned.length})`
          : ""),
      text,
      retrievedAt: now,
    },
  ];
  const licenseList = shortStrings(repo.cardData?.license, 12);
  const languages = shortStrings(repo.cardData?.language, 200);
  const paperIds = [
    ...new Set(
      (repo.tags ?? [])
        .filter((t) =>
          /^arxiv:(?:\d{4}\.\d{4,5}|[a-z][a-z.\-]*\/\d{7})(?:v\d+)?$/i.test(t),
        )
        .map((t) => t.slice(6)),
    ),
  ].slice(0, 16);
  const benchmarkResults = retrievalBenchmarks(repo.cardData?.["model-index"]);
  const facts = licenseList.length
    ? ["cardData.license: " + licenseList.join(", ")]
    : [];
  if (repo.safetensors?.total !== undefined)
    facts.push("safetensors.total: " + repo.safetensors.total + " parameters");
  if (languages.length)
    facts.push("cardData.language: " + languages.join(", "));
  if (paperIds.length) facts.push("arXiv references: " + paperIds.join(", "));
  for (const b of benchmarkResults)
    facts.push(
      `model-index: ${b.benchmark} · language: ${b.language} · split: ${b.split} · ${b.metric}: ${b.value}`,
    );
  if (facts.length) {
    const uri = metadataUrl + repo.sha;
    items.push({
      level: "metadata",
      title: id + " Hub metadata",
      entityId: "hf:" + id,
      uri,
      url: uri,
      revision: repo.sha,
      hubMetadata: {
        license: licenseList,
        languages,
        parameterCount: repo.safetensors?.total,
        paperIds,
        benchmarkResults,
      },
      text: facts.join("\n"),
      retrievedAt: now,
    });
  }
  return { items };
}
