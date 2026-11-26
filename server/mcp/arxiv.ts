import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { setTimeout as delay } from "node:timers/promises";
import { SaxesParser } from "saxes";
import { z } from "zod";
import type { McpEvidenceItem } from "../../src/mcp-types.ts";

export const arxivEndpoint = "https://export.arxiv.org/api/query";
const paperId = /^(?:\d{4}\.\d{4,5}|[A-Za-z][A-Za-z.-]*\/\d{7})(?:v[1-9]\d*)?$/;
const search = z
  .object({
    query: z.string().trim().min(1).max(300),
    limit: z.number().int().min(1).max(10).default(5),
    sort: z
      .enum(["relevance", "submittedDate", "lastUpdatedDate"])
      .default("relevance"),
  })
  .strict();
const read = z.object({ id: z.string().max(100).regex(paperId) }).strict();
let queue = Promise.resolve();
let nextRequest = 0;

async function entries(
  fetcher: typeof fetch,
  params: URLSearchParams,
  signal: AbortSignal,
) {
  const pending = queue.then(async () => {
    signal.throwIfAborted();
    await delay(Math.max(0, nextRequest - Date.now()), undefined, { signal });
    nextRequest = Date.now() + 3100;
    const response = await fetcher(arxivEndpoint + "?" + params, {
      headers: { Accept: "application/atom+xml" },
      signal,
    });
    if (!response.ok) throw new Error("arXiv returned HTTP " + response.status);
    const text = await response.text();
    const parser = new SaxesParser({ xmlns: true });
    const papers: {
      id: string;
      title: string;
      summary: string;
      published: string;
      updated: string;
      author: string;
    }[] = [];
    let entry: (typeof papers)[number] | undefined;
    let field = "";
    const stack: string[] = [];
    parser.on("doctype", () => {
      throw new Error("Unexpected arXiv document type.");
    });
    parser.on("opentag", (tag) => {
      stack.push(tag.local);
      if (tag.local === "entry")
        entry = {
          id: "",
          title: "",
          summary: "",
          published: "",
          updated: "",
          author: "",
        };
      const parent = stack.at(-2);
      field =
        parent === "entry" &&
        ["id", "title", "summary", "published", "updated"].includes(tag.local)
          ? tag.local
          : parent === "author" && tag.local === "name"
            ? "author"
            : "";
      if (field === "author" && entry?.author) entry.author += ", ";
    });
    parser.on("text", (value) => {
      if (entry && field) entry[field as keyof typeof entry] += value;
    });
    parser.on("closetag", (tag) => {
      if (tag.local === "entry" && entry) {
        papers.push(entry);
        entry = undefined;
      }
      field = "";
      stack.pop();
    });
    parser.write(text).close();
    return papers.map((p) => {
      const u = URL.parse(p.id.trim());
      const id = u?.pathname.replace(/^\/abs\//, "") ?? "";
      if (
        !u ||
        !["arxiv.org", "www.arxiv.org"].includes(u.hostname) ||
        !paperId.test(id) ||
        !p.title.trim()
      )
        throw new Error("arXiv returned invalid paper metadata.");
      return {
        ...p,
        id,
        title: p.title.replace(/\s+/g, " ").trim(),
        summary: p.summary.replace(/\s+/g, " ").trim(),
      };
    });
  });
  queue = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
}

export async function withArxiv<T>(
  fetcher: typeof fetch,
  signal: AbortSignal,
  work: (client: Client) => Promise<T>,
) {
  const server = new McpServer({ name: "nemodoc-arxiv", version: "1.0" });
  const invoke = async (params: URLSearchParams, requestedId?: string) => {
    const papers = await entries(fetcher, params, signal);
    const items: McpEvidenceItem[] = papers
      .filter(
        (p) =>
          !requestedId ||
          (requestedId.match(/v\d+$/)
            ? p.id === requestedId
            : p.id.replace(/v\d+$/, "") === requestedId),
      )
      .map((p) => {
        const id = p.id.replace(/v\d+$/, "");
        const url = "https://arxiv.org/abs/" + p.id;
        const versioned = /v\d+$/.test(p.id);
        if (requestedId && !versioned)
          throw new Error("arXiv did not return a versioned paper record.");
        return {
          entityId: "arxiv:" + id,
          level: requestedId ? (p.summary ? "abstract" : "metadata") : "lead",
          uri: url,
          url,
          revision: versioned ? p.id : undefined,
          title: p.title,
          text: (requestedId
            ? "Title: " +
              p.title +
              "\narXiv ID: " +
              p.id +
              "\nAuthors: " +
              p.author +
              "\nPublished: " +
              p.published +
              "\nUpdated: " +
              p.updated +
              "\nAbstract: " +
              p.summary
            : p.title + " · " + p.author + " · " + p.published
          ).slice(0, 12000),
          retrievedAt: Date.now(),
        };
      });
    return {
      structuredContent: { items },
      content: [{ type: "text" as const, text: JSON.stringify({ items }) }],
    };
  };
  server.registerTool(
    "search_papers",
    {
      description:
        "Find arXiv papers by keywords. Search results are leads; read a paper record for citable evidence.",
      inputSchema: search,
      annotations: { readOnlyHint: true },
    },
    ({ query, limit, sort }) => {
      const terms = query
        .split(/\s+/)
        .map((word) => word.replace(/["\\]/g, ""))
        .filter(Boolean)
        .map((word) => 'all:"' + word + '"');
      return invoke(
        new URLSearchParams({
          search_query: terms.join(" AND "),
          max_results: String(limit),
          sortBy: sort,
          sortOrder: "descending",
        }),
      );
    },
  );
  server.registerTool(
    "read_paper",
    {
      description:
        "Read the versioned arXiv abstract and bibliographic metadata, by arXiv ID. This does not retrieve the full paper.",
      inputSchema: read,
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      invoke(new URLSearchParams({ id_list: id, max_results: "1" }), id),
  );
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "NemoDoc", version: "1" });
  try {
    await server.connect(right);
    await client.connect(left);
    return await work(client);
  } finally {
    await client.close();
    await server.close();
  }
}
