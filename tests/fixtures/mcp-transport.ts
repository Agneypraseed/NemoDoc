import type { CallToolResult } from "@modelcontextprotocol/client";

/** Deterministic remote boundaries for the real SDK client, arXiv adapter and Hub verifier. */
export function createMcpFixture() {
  const model = "example/atlas-small";
  const requests: { url: string; method: string; body?: any }[] = [];
  const fixture = {
    requests,
    license: "mit",
    toolDescription: "Read a public project record.",
    customToolNames: ["read_record"],
    customResult: undefined as CallToolResult | undefined,
    status: 200,
    requireSearchTags: false,
    fetcher: (async (target, init) => {
      const url = new URL(String(target));
      const method = init?.method ?? "GET";
      const input =
        typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      requests.push({ url: url.href, method, body: input });
      if (fixture.status !== 200)
        return new Response(null, { status: fixture.status });
      const revision =
        fixture.license === "mit" ? "a".repeat(40) : "b".repeat(40);
      const card = (license: string) =>
        "---\nlicense: " +
        license +
        "\n---\n# Atlas Small\nA multilingual retrieval model. Public model card.";
      if (url.hostname === "export.arxiv.org")
        return new Response(
          '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2401.00001v1</id><title>Atlas Retrieval</title><summary>We compare synthetic multilingual retrieval baselines.</summary><published>2024-01-01T00:00:00Z</published><updated>2024-01-02T00:00:00Z</updated><author><name>A. Author</name></author></entry></feed>',
          { headers: { "Content-Type": "application/atom+xml" } },
        );
      if (
        url.hostname === "huggingface.co" &&
        url.pathname.startsWith("/api/models/")
      )
        return Response.json({
          id: model,
          sha: url.pathname.endsWith("main")
            ? revision
            : url.pathname.split("/").at(-1),
          private: false,
          tags: ["arxiv:2401.00001"],
          cardData: {
            license: fixture.license,
            language: ["de", "en"],
            "model-index": [
              {
                results: ["default", "de"].map((config) => ({
                  dataset: {
                    name: "Synthetic retrieval",
                    config,
                    split: "test",
                  },
                  task: { type: "Retrieval" },
                  metrics: [{ type: "ndcg_at_10", value: 0.81 }],
                })),
              },
            ],
          },
          safetensors: { total: 123456 },
        });
      if (
        url.hostname === "huggingface.co" &&
        url.pathname.startsWith("/" + model + "/raw/")
      )
        return new Response(
          card(url.pathname.includes("a".repeat(40)) ? "mit" : "apache-2.0"),
        );
      if (!["huggingface.co", "mcp.example.org"].includes(url.hostname))
        throw new Error("Unexpected fixture destination.");
      if (method === "GET" || method === "DELETE")
        return new Response(null, { status: 405 });
      const result = (value: unknown) =>
        Response.json({ jsonrpc: "2.0", id: input.id, result: value });
      if (input.method === "server/discover")
        return Response.json({
          jsonrpc: "2.0",
          id: input.id,
          error: { code: -32601, message: "Method not found" },
        });
      if (input.method === "initialize")
        return result({
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "Research fixture", version: "1.0" },
        });
      if (
        input.method === "notifications/initialized" ||
        input.method === "notifications/cancelled"
      )
        return new Response(null, { status: 202 });
      const hf = url.hostname === "huggingface.co";
      if (input.method === "tools/list")
        return result({
          tools: hf
            ? [
                {
                  name: "hf_fs",
                  description: "Hub filesystem",
                  inputSchema: {
                    type: "object",
                    properties: { operations: { type: "array" } },
                  },
                },
              ]
            : [
                ...fixture.customToolNames.map((name) => ({
                  name,
                  description: fixture.toolDescription,
                  annotations: { readOnlyHint: true },
                  inputSchema: {
                    type: "object",
                    properties: { id: { type: "string" } },
                    required: ["id"],
                    additionalProperties: false,
                  },
                })),
                {
                  name: "write_record",
                  annotations: { readOnlyHint: false },
                  inputSchema: { type: "object", properties: {} },
                },
              ],
        });
      if (input.method === "tools/call") {
        if (!hf)
          return result(
            fixture.customResult ?? {
              content: [
                {
                  type: "resource",
                  resource: {
                    uri: "https://mcp.example.org/records/atlas",
                    mimeType: "text/plain",
                    text: "Atlas is a multilingual retrieval model.",
                  },
                },
              ],
            },
          );
        const op = input.params.arguments.operations[0];
        const data =
          op.cmd === "search"
            ? {
                entries:
                  fixture.requireSearchTags && !op.args.includes("--tag")
                    ? []
                    : [
                        {
                          path: model,
                          private: false,
                          task: "feature-extraction",
                          likes: 12,
                          downloads: 100,
                        },
                      ],
              }
            : { content: card(fixture.license) };
        const value = {
          results: [{ index: 0, status: "success", result: data }],
        };
        return result({
          structuredContent: value,
          content: [{ type: "text", text: JSON.stringify(value) }],
        });
      }
      throw new Error("Unexpected fixture MCP method " + input.method);
    }) as typeof fetch,
  };
  return fixture;
}
