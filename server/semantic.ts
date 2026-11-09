import { createHash } from "node:crypto";
import { retrieve, type Excerpt, type InputSource } from "./retrieval.ts";
import { providerJSON, type RuntimeSettings } from "./settings.ts";
import { providerKind } from "./providers.ts";

const vectorCacheLimit = 12000;

export function chunks(sources: InputSource[]): Excerpt[] {
  const result: Excerpt[] = [];
  for (const source of sources)
    source.pages.forEach((page, index) => {
      for (let start = 0; start < page.length; start += 1200) {
        const text = page.slice(start, start + 1500).trim();
        if (text)
          result.push({
            id: result.length + 1,
            sourceId: source.id,
            sourceName: source.name,
            page: index + 1,
            text,
          });
      }
    });
  return result;
}
export function cosine(a: number[], b: number[]) {
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return dot / (Math.sqrt(aa * bb) || 1);
}
export class SemanticRetriever {
  private vectors = new Map<string, number[]>();
  constructor(private fetcher: typeof fetch) {}
  private embeddingInput(
    text: string,
    settings: RuntimeSettings,
    title?: string,
  ) {
    if (!/embeddinggemma/i.test(settings.embeddingModel)) return text;
    return title === undefined
      ? `task: search result | query: ${text}`
      : `title: ${title || "none"} | text: ${text}`;
  }
  private hash(text: string, settings: RuntimeSettings) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          settings.embeddingBaseUrl,
          settings.embeddingModel,
          settings.apiKey,
          text,
        ]),
      )
      .digest("hex");
  }
  async search(
    sources: InputSource[],
    question: string,
    settings: RuntimeSettings,
    signal?: AbortSignal,
  ) {
    if (!settings.semantic)
      return { citations: retrieve(sources, question), mode: "keyword" };
    const passages = chunks(sources);
    if (!passages.length) return { citations: [], mode: "semantic" };
    // Keep this search's vectors even if concurrent searches evict the cache.
    const vectors = new Map<string, number[]>();
    const missingInputs = new Map<string, string>();
    const keys = passages.map((passage) => {
      const input = this.embeddingInput(
        passage.text,
        settings,
        passage.sourceName,
      );
      const key = this.hash(input, settings);
      const cached = this.vectors.get(key);
      if (cached) vectors.set(key, cached);
      else missingInputs.set(key, input);
      return key;
    });
    const missing = [...missingInputs];
    for (let start = 0; start < missing.length; start += 32) {
      const batch = missing.slice(start, start + 32);
      const data = await providerJSON(
        this.fetcher,
        settings.embeddingBaseUrl.replace(/\/$/, "") + "/embeddings",
        {
          model: settings.embeddingModel,
          input: batch.map(([, input]) => input),
          encoding_format: "float",
          ...(providerKind(settings.embeddingBaseUrl) === "nvidia"
            ? { input_type: "passage", truncate: "END" }
            : {}),
        },
        settings,
        signal,
        "embedding",
      );
      if (!Array.isArray(data.data) || data.data.length !== batch.length)
        throw new Error("The embedding endpoint returned an incomplete index.");
      if (
        new Set(data.data.map((entry: any) => entry.index)).size !==
        batch.length
      )
        throw new Error(
          "The embedding endpoint returned duplicate vector indexes.",
        );
      for (const entry of data.data) {
        if (
          !Number.isInteger(entry.index) ||
          !batch[entry.index] ||
          !Array.isArray(entry.embedding) ||
          !entry.embedding.length ||
          !entry.embedding.every(
            (n: unknown) => typeof n === "number" && Number.isFinite(n),
          )
        )
          throw new Error("The embedding endpoint returned invalid vectors.");
        vectors.set(batch[entry.index][0], entry.embedding);
      }
    }
    const query = await providerJSON(
      this.fetcher,
      settings.embeddingBaseUrl.replace(/\/$/, "") + "/embeddings",
      {
        model: settings.embeddingModel,
        input: [this.embeddingInput(question, settings)],
        encoding_format: "float",
        ...(providerKind(settings.embeddingBaseUrl) === "nvidia"
          ? { input_type: "query", truncate: "END" }
          : {}),
      },
      settings,
      signal,
      "embedding",
    );
    const vector = query.data?.[0]?.embedding;
    if (
      !Array.isArray(vector) ||
      !vector.length ||
      !vector.every((n: unknown) => typeof n === "number" && Number.isFinite(n))
    )
      throw new Error("The query embedding is invalid.");
    let invalidDimensions = false;
    for (const [key, embedded] of vectors) {
      if (embedded.length === vector.length) continue;
      invalidDimensions = true;
      if (this.vectors.get(key) === embedded) this.vectors.delete(key);
    }
    if (invalidDimensions)
      throw new Error("The embedding dimensions do not match.");
    for (const [key] of missing) this.vectors.set(key, vectors.get(key)!);
    const oldest = this.vectors.keys();
    while (this.vectors.size > vectorCacheLimit)
      this.vectors.delete(oldest.next().value!);
    let selected = passages
      .map((p, index) => ({
        ...p,
        score: cosine(vector, vectors.get(keys[index])!),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
    if (settings.rerank) {
      const data = await providerJSON(
        this.fetcher,
        settings.rerankUrl,
        {
          model: settings.rerankModel,
          ...(providerKind(settings.rerankUrl) === "nvidia"
            ? {
                query: { text: question },
                passages: selected.map((p) => ({ text: p.text })),
                truncate: "END",
              }
            : {
                query: question,
                documents: selected.map((p) => p.text),
                top_n: selected.length,
              }),
        },
        settings,
        signal,
        "rerank",
      );
      const rankings = data.rankings ?? data.results;
      if (
        !Array.isArray(rankings) ||
        !rankings.length ||
        new Set(rankings.map((r) => r.index)).size !== rankings.length ||
        rankings.some(
          (r) =>
            !Number.isInteger(r.index) ||
            !selected[r.index] ||
            !Number.isFinite(r.logit ?? r.relevance_score),
        )
      )
        throw new Error("The reranker returned an invalid result.");
      selected = rankings.map((r) => ({
        ...selected[r.index],
        score: r.logit ?? r.relevance_score ?? 0,
      }));
    }
    // Include a representative spread for overview questions, not just the closest passage.
    const overview = /summari[sz]e|overview|key ideas|study guide/i.test(
      question,
    );
    const result = overview
      ? [...selected.slice(0, 5), ...retrieve(sources, "overview", 5)]
      : selected.slice(0, 10);
    const unique = result.filter(
      (p, i) =>
        result.findIndex(
          (q) =>
            q.sourceId === p.sourceId && q.page === p.page && q.text === p.text,
        ) === i,
    );
    return {
      citations: unique.map((p, i) => ({
        id: i + 1,
        sourceId: p.sourceId,
        sourceName: p.sourceName,
        page: p.page,
        text: p.text,
      })),
      mode: settings.rerank ? "semantic + rerank" : "semantic",
    };
  }
}
