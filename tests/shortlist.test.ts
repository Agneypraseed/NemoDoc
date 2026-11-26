import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import type { AgentCitation, AgentRun } from "../src/agent-types.ts";
import type {
  McpEvidenceItem,
  McpGrant,
  McpScopedTool,
} from "../src/mcp-types.ts";
import { AgentWorker, registerAgent } from "../server/agent.ts";
import { AgentStore } from "../server/agent-store.ts";
import { taskInput } from "../src/agent-types.ts";
import { SettingsStore } from "../server/settings.ts";
import {
  advanceShortlistBaseline,
  compareShortlist,
  modelComparison,
  parseShortlistInput,
  requestedLanguageTags,
  requestedShortlistSize,
  shortlistInput,
  verifyShortlist,
} from "../server/shortlist.ts";

const modelId = "fixture/atlas";
const excerpt =
  "Atlas license MIT. Size 384. GERMAN-Retrieval language de split test metric nDCG@10 score 0.83.";
const record: AgentCitation = {
  id: 1,
  sourceId: "mcp:abc",
  serverId: "huggingface",
  kind: "mcp",
  entityId: "hf:" + modelId,
  sourceName: modelId,
  sourceUri: "https://huggingface.co/fixture/atlas/blob/abc/README.md",
  revision: "a".repeat(40),
  page: 1,
  text: excerpt,
  evidenceLevel: "full-text",
  retrievedAt: 75,
};
const input = {
  name: modelId,
  identityCitationId: 1,
  fields: [
    {
      key: "license",
      observations: [{ citationId: 1, value: "MIT", excerpt }],
    },
    { key: "maximum sequence length", observations: [] },
  ],
};
const run = { citations: [record], startedAt: 50 } as AgentRun;
const score = {
  name: "GERMAN-Retrieval",
  language: "de",
  split: "test",
  metric: "nDCG@10",
};

test("double-encoded generic shortlist arrays still require complete valid JSON", () => {
  const encodedFields = input.fields.map((f) => ({
    ...f,
    observations: JSON.stringify(f.observations),
  }));
  assert.deepEqual(
    parseShortlistInput({
      candidates: JSON.stringify([
        { ...input, fields: JSON.stringify(encodedFields) },
      ]),
    }),
    { candidates: [input] },
  );
  assert.throws(() =>
    parseShortlistInput({ candidates: '[{"name":"x" extra]' }),
  );
});

test("shortlist size recognizes direct requests and explicit task scope overrides the prompt", () => {
  for (const [prompt, expected] of [
    ["Find three multilingual embedding models.", 3],
    ["Read two pages then compare 4 suppliers.", 4],
    ["Choose twelve models.", 12],
    ["Compare vendors and read 3 pages.", undefined],
    ["Find 13 models.", undefined],
  ] as const)
    assert.equal(requestedShortlistSize({ prompt }), expected);
  assert.equal(
    requestedShortlistSize({ prompt: "Find three models", shortlistSize: 2 }),
    2,
  );
});

test("model comparison binds metadata, referenced papers and external benchmark claims to the same original model and evaluation", () => {
  const card = {
    ...record,
    text: "---\nlicense: bsd\n---\nOriginal Atlas model. arXiv:2401.00001v2",
  };
  const metadata: AgentCitation = {
    ...record,
    id: 2,
    sourceUri: record.sourceUri + "?metadata",
    evidenceLevel: "metadata",
    text: "cardData.license: mit\nsafetensors.total: 123 parameters\nmodel-index: Retrieval · language: en · split: test · nDCG: 0.8",
    hubMetadata: {
      license: ["mit"],
      parameterCount: 123,
      benchmarkResults: [
        {
          benchmark: "Retrieval",
          language: "en",
          split: "test",
          metric: "nDCG",
          value: 0.8,
        },
      ],
    },
  };
  const paper: AgentCitation = {
    ...record,
    id: 3,
    serverId: "arxiv",
    entityId: "arxiv:2401.00001",
    sourceUri: "https://arxiv.org/abs/2401.00001v2",
    revision: "2401.00001v2",
    sourceName: "Atlas reference",
    evidenceLevel: "abstract",
    text: "Title: Atlas reference\narXiv ID: 2401.00001v2\nAbstract: a literature review.",
  };
  const web: AgentCitation = {
    ...record,
    id: 4,
    kind: "web",
    serverId: undefined,
    entityId: undefined,
    url: "https://example.org/results",
    sourceUri: "https://example.org/results",
    text: "Atlas, Retrieval, en, test, nDCG: 0.8\nAtlas-XL, Retrieval, de, test, nDCG: 0.8",
  };
  const [result] = modelComparison(
    [card],
    {
      ...run,
      citations: [
        card,
        metadata,
        paper,
        web,
        {
          ...paper,
          id: 8,
          revision: "2401.00001v1",
          sourceUri: "https://arxiv.org/abs/2401.00001v1",
        },
        {
          ...metadata,
          id: 9,
          revision: "obsolete",
          text: "cardData.license: stale",
          hubMetadata: { license: ["stale"] },
        },
      ],
    },
    requestedLanguageTags("English and German retrieval"),
  );
  const cell = (key: string) => result.fields.find((f) => f.key === key)!;
  assert.equal(cell("License").status, "conflicting");
  assert.deepEqual(
    cell("License").observations.map((o) => o.value),
    ["mit", "bsd"],
  );
  assert.equal(
    cell("Size (parameter count)").observations[0].value,
    "123 parameters",
  );
  assert.deepEqual(
    cell("Papers referenced by model card").observations.map(
      (o) => o.citationId,
    ),
    [3],
  );
  assert.deepEqual(
    cell("Publisher-reported benchmark score").observations.map(
      (o) => o.citationId,
    ),
    [2],
  );
  assert.deepEqual(
    cell("External benchmark verification (English)").observations.map(
      (o) => o.citationId,
    ),
    [4],
  );
  assert.equal(
    cell("Publisher-reported benchmark score (German)").status,
    "missing",
  );
  assert.equal(
    cell("External benchmark verification (German)").status,
    "missing",
  );
  const [other] = modelComparison(
    [card],
    {
      ...run,
      citations: [
        card,
        metadata,
        {
          ...web,
          text: "Atlas Retrieval en train nDCG: 0.8\nAtlas-XL Retrieval en test nDCG: 0.8\nAtlas Retrieval en test nDCG: 0.3 and loss: 0.8",
        },
      ],
    },
    ["en"],
  );
  assert.equal(
    other.fields.find(
      (f) => f.key === "External benchmark verification (English)",
    )?.status,
    "missing",
  );
});

test("shortlist cells require original values, verified identity and compatible benchmark dimensions", () => {
  const compile = (fields: unknown[], citations = [record]) =>
    verifyShortlist(
      shortlistInput.parse({ candidates: [{ ...input, fields }] }),
      { ...run, citations },
    );
  const field = (value: string) => ({
    key: "benchmarkScore",
    benchmark: score,
    observations: [{ value, citationId: 1, excerpt }],
  });
  const [candidate] = compile([...input.fields, field("0.83")]);
  assert.equal(candidate.id, "hf:" + modelId);
  assert.equal(candidate.fields[1].status, "missing");
  assert.deepEqual(candidate.fields[2].observations[0], {
    value: "0.83",
    citationId: 1,
    sourceUri: record.sourceUri,
    sourceName: modelId,
    excerpt,
    retrievedAt: 75,
    revision: record.revision,
    evidenceLevel: "full-text",
    benchmark: score,
  });
  assert.throws(() => compile([field("83")]), /Transcribe/);
  assert.throws(
    () =>
      compile([
        { ...field("0.83"), benchmark: { ...score, split: "validation" } },
      ]),
    /dimensions/,
  );
  assert.throws(
    () => compile([{ ...field("0.83"), benchmark: undefined }]),
    /only with/,
  );
  assert.throws(
    () => compile(input.fields, [{ ...record, revision: undefined }]),
    /pinned/,
  );
  const conflicting = {
    key: "license",
    observations: [
      ...input.fields[0].observations,
      { value: "BSD", citationId: 2, excerpt: "Atlas License BSD" },
    ],
  };
  const other: AgentCitation = {
    ...record,
    id: 2,
    text: "Atlas License BSD",
    sourceName: "Benchmark register",
    entityId: "mcp:other:record",
  };
  assert.equal(
    compile([conflicting], [record, other])[0].fields[0].status,
    "conflicting",
  );
  assert.throws(
    () =>
      compile(
        [conflicting],
        [record, { ...other, entityId: "hf:other/model" }],
      ),
    /another model/,
  );
  assert.throws(() => compile([conflicting], [record]), /original record/);
  assert.throws(
    () =>
      compile(
        [
          {
            ...conflicting,
            observations: [
              { value: "BSD", citationId: 2, excerpt: "License BSD" },
            ],
          },
        ],
        [record, other],
      ),
    /explicitly identify/,
  );
  const revised = structuredClone(candidate);
  revised.fields[0].observations[0].value = "BSD";
  revised.identity.revision = "b".repeat(40);
  const previous = { runId: "old", candidates: [candidate] };
  assert.deepEqual(compareShortlist([revised], previous).changes?.changed, [
    { id: candidate.id, fields: ["Revision", "license"] },
  ]);
  assert.deepEqual(compareShortlist([], previous).changes?.unverified, [
    candidate.id,
  ]);
  assert.equal(
    compareShortlist([], previous).changes?.previousCandidates[0].fields[0]
      .observations[0].value,
    "MIT",
  );
  const newcomer = { ...revised, id: "hf:fixture/newcomer" };
  const partial = compareShortlist([newcomer], previous);
  const next = advanceShortlistBaseline("partial", partial, previous, true)!;
  assert.deepEqual(
    next.candidates.map((c) => c.id),
    [newcomer.id, candidate.id],
  );
  assert.deepEqual(compareShortlist([newcomer], next).changes?.added, []);
  const unreadFields = structuredClone(candidate);
  unreadFields.fields[0].status = "missing";
  unreadFields.fields[0].observations = [];
  const restored = advanceShortlistBaseline(
    "partial",
    { candidates: [unreadFields] },
    previous,
    true,
  )!;
  assert.equal(restored.candidates[0].fields[0].observations[0].value, "MIT");
  assert.equal(unreadFields.fields[0].status, "missing");
});

test("MCP-only watch delegates scoped reads, saves observed data, survives source outages and resumes after a narrowed grant review", async () => {
  const definition = (name: string): McpScopedTool => ({
    name,
    serverName: "Test Hub",
    serverId: "huggingface",
    revision: "v1",
    description: "Read public records",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  });
  let online = true,
    revision = "v1";
  const registry = {
    tools(grants: McpGrant[]) {
      for (const grant of grants)
        if (
          grant.serverId !== "huggingface" ||
          grant.revision !== revision ||
          grant.toolNames.some(
            (n) => !["search_models", "read_model_card"].includes(n),
          )
        )
          throw Error("Connection revision or tool changed.");
      return grants.flatMap((grant) =>
        grant.toolNames.map((name) => ({ ...definition(name), revision })),
      );
    },
    async call(_grants: McpGrant[], _id: string, name: string) {
      if (!online) throw Error("The source is unavailable.");
      const item: McpEvidenceItem = {
        level: name === "search_models" ? "lead" : "full-text",
        entityId: record.entityId,
        title: modelId,
        uri: record.sourceUri!,
        revision: record.revision,
        retrievedAt: 75,
        text: name === "search_models" ? "Candidate only" : excerpt,
      };
      return { items: [item] };
    },
  };
  const toolCall = (name: string, args: unknown) => ({
    content: null,
    tool_calls: [
      {
        id: randomUUID(),
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  });
  const provider = (async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const names = (body.tools as { function: { name: string } }[]).map(
      (t) => t.function.name,
    );
    const results = body.messages
      .filter((m: { role: string }) => m.role === "tool")
      .map((m: { content: string }) => JSON.parse(m.content));
    const reply = (message: unknown) =>
      Response.json({ id: randomUUID(), choices: [{ message }] });
    if (body.messages[0].content.includes("You are Specialist")) {
      assert.ok(!names.includes("save_shortlist"));
      const name = names.find((n) =>
        n.endsWith(results.length ? "_read_model_card" : "_search_models"),
      );
      if (!results.length) return reply(toolCall(name!, {}));
      if (results[0]?.error)
        return reply({ content: "The requested source could not be read." });
      if (results.length === 1) {
        assert.equal(results[0].items[0].evidence, false);
        assert.equal(results[0].items[0].id, undefined);
        return reply(toolCall(name!, {}));
      }
      return reply({ content: "The original card specifies MIT [1]." });
    }
    if (!results.length)
      return reply(
        toolCall("delegate_agents", {
          agents: [
            {
              name: "Specialist",
              kind: "web_researcher",
              instructions: "Read the selected Hub model.",
            },
          ],
        }),
      );
    if (!online)
      return reply({ content: "The selected server was unavailable." });
    return reply(
      toolCall("save_shortlist", {
        candidates: [input],
        shortfallReason:
          "The selected catalog returned one original model card.",
      }),
    );
  }) as typeof fetch;
  const app = express();
  app.use(express.json());
  const { worker, data } = registerAgent(
    app,
    new SettingsStore({
      apiKey: "fixture",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      model: "nvidia/test-nemotron",
    }),
    provider,
    undefined,
    undefined,
    undefined,
    undefined,
    registry,
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const api = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const post = (endpoint: string, input: unknown) =>
    fetch(api + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  try {
    const grant = {
      serverId: "huggingface",
      revision,
      toolNames: ["search_models", "read_model_card"],
    };
    const created = await post("/api/agent/task", {
      notebookId: "test",
      sourceIds: [],
      mcpSources: [grant],
      verifiedShortlist: true,
      shortlistSize: 2,
      allowDelegation: true,
      title: "Watch Atlas",
      prompt: "Find the license",
      dueAt: 100,
      repeatHours: 24,
      skillId: "autonomous-tools",
    });
    assert.equal(created.status, 200);
    const task = data.state.tasks[0];
    await worker.tick(task.dueAt);
    const first = data.state.runs[0];
    assert.equal(first.status, "completed", first.error);
    assert.equal(first.agents?.[0].status, "completed");
    assert.equal(first.citations.length, 1);
    assert.equal(first.shortlist?.candidates[0].id, "hf:" + modelId);
    assert.equal(first.shortlist?.requestedSize, 2);
    assert.match(
      first.shortlist!.selectionNote!,
      /Verified 1 of the 2 requested/,
    );
    assert.equal(task.shortlistBaseline?.runId, first.id);
    assert.deepEqual(first.sourceActivity, [
      {
        serverId: "huggingface",
        serverName: "Test Hub",
        calls: 2,
        candidates: 1,
        failures: 0,
      },
    ]);
    online = false;
    await worker.tick(task.dueAt);
    const failedLookup = data.state.runs[0];
    assert.equal(failedLookup.status, "completed", failedLookup.error);
    assert.match(
      failedLookup.shortlist!.selectionNote!,
      /Verified 0 of the 2 requested/,
    );
    assert.deepEqual(failedLookup.shortlist?.changes?.unverified, [
      "hf:" + modelId,
    ]);
    assert.equal(
      failedLookup.shortlist?.changes?.previousCandidates[0].identity.excerpt,
      excerpt,
    );
    assert.equal(task.shortlistBaseline?.runId, first.id);
    assert.equal(task.status, "active");
    assert.ok(failedLookup.sourceActivity?.[0].failures);
    revision = "v2";
    worker.recheckMcpPermissions();
    assert.equal(task.status, "paused");
    assert.match(task.pauseReason!, /huggingface.*revision/i);
    const review = (
      toolNames: string[],
      serverId = "huggingface",
      version = revision,
    ) =>
      post("/api/agent/task/mcp-review", {
        id: task.id,
        mcpSources: [{ serverId, revision: version, toolNames }],
      });
    assert.equal((await review(["extra_tool"])).status, 409);
    assert.equal(
      (await review(["read_model_card"], "different-server")).status,
      409,
    );
    assert.equal(
      (await review(["read_model_card"], "huggingface", "v1")).status,
      409,
    );
    assert.equal(task.status, "paused");
    const nextDue = task.dueAt;
    assert.equal((await review(["read_model_card"])).status, 200);
    assert.equal(task.status, "active");
    assert.equal(task.dueAt, nextDue);
    assert.equal(task.pauseReason, undefined);
    assert.equal(task.shortlistBaseline?.runId, first.id);
  } finally {
    worker.stop();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("shortlist turns require an original card and fence the final saves even if the model requests an earlier tool", async () => {
  const names = ["search_models", "read_model_card"];
  const grant = { serverId: "huggingface", revision: "v1", toolNames: names };
  let searches = 0,
    calls = 0,
    reads = 0;
  const registry = {
    tools: () =>
      names.map((name): McpScopedTool => ({
        name,
        description: "Fixture",
        inputSchema: {
          type: "object",
          properties: { modelId: { type: "string" } },
        },
        serverId: grant.serverId,
        serverName: "Hub",
        revision: grant.revision,
      })),
    async call(_grants: McpGrant[], _id: string, name: string) {
      if (name === "read_model_card") reads++;
      else searches++;
      const item: McpEvidenceItem = {
        entityId: record.entityId,
        level: name === "read_model_card" ? "full-text" : "lead",
        title: modelId,
        uri: record.sourceUri!,
        revision: record.revision,
        text: excerpt,
        retrievedAt: 75,
      };
      return { items: [item] };
    },
  };
  const provider = (async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const offered = body.tools.map(
      (tool: { function: { name: string } }) => tool.function.name,
    );
    calls++;
    const search = "mcp_0_search_models",
      card = "mcp_1_read_model_card";
    let tool: string = search,
      args: unknown = {};
    if (calls === 2 || calls === 3) {
      assert.deepEqual(offered, [card]);
      assert.equal(body.tool_choice.function.name, card);
      assert.match(body.messages.at(-1).content, /fixture\/atlas/);
      if (calls === 3) {
        tool = card;
        args = { modelId };
      }
    }
    if (calls >= 16) {
      assert.deepEqual(offered, ["save_shortlist"]);
      assert.equal(body.tool_choice.function.name, "save_shortlist");
      if (calls === 17) {
        tool = "save_shortlist";
        args = {
          candidates: [
            {
              ...input,
              fields: [
                {
                  key: "license",
                  observations: [{ value: "BSD", citationId: 1, excerpt }],
                },
              ],
            },
          ],
        };
      }
      if (calls === 18) {
        assert.ok(
          body.messages.some(
            (m: { role: string; content: string | null }) =>
              m.role === "tool" && m.content?.includes("Transcribe"),
          ),
        );
        tool = "save_shortlist";
        args = { candidates: [input] };
      }
    }
    return Response.json({
      id: randomUUID(),
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: randomUUID(),
                type: "function",
                function: { name: tool, arguments: JSON.stringify(args) },
              },
            ],
          },
        },
      ],
    });
  }) as typeof fetch;
  const data = new AgentStore();
  const config = {
    baseUrl: "https://integrate.api.nvidia.com/v1",
    apiKey: "fixture",
    model: "nvidia/test-nemotron",
  };
  data.state.tasks.push({
    ...taskInput.parse({
      notebookId: "book",
      title: "Find models",
      skillId: "autonomous-tools",
      prompt: "Compare models",
      dueAt: 1,
      sourceIds: [],
      mcpSources: [grant],
      verifiedShortlist: true,
    }),
    id: "task",
    createdAt: 0,
    status: "active",
    connection: config,
  });
  await new AgentWorker(
    data,
    new SettingsStore(config),
    provider,
    undefined,
    undefined,
    undefined,
    undefined,
    registry,
  ).tick(1);
  const run = data.state.runs[0];
  assert.equal(run.status, "completed", run.error);
  assert.equal(calls, 18);
  assert.equal(searches, 13);
  assert.equal(reads, 1);
  assert.equal(
    run.steps.filter(
      (s) => s.tool.endsWith("_search_models") && s.status === "rejected",
    ).length,
    2,
  );
  assert.equal(run.shortlist?.candidates[0].identity.revision, record.revision);
});

test("watch refreshes an original omitted from discovery, redirects a malformed save and follows only references found on selected cards", async () => {
  const grants: McpGrant[] = [
    {
      serverId: "huggingface",
      revision: "v1",
      toolNames: ["search_models", "read_model_card"],
    },
    { serverId: "arxiv", revision: "v1", toolNames: ["read_paper"] },
  ];
  const newcomer = "fixture/another-model";
  const alternative = "fixture/third-model";
  const paperId = "2401.00001v2";
  const calls: string[] = [];
  const registry = {
    tools: () =>
      grants.flatMap((g) =>
        g.toolNames.map((name): McpScopedTool => ({
          name,
          serverId: g.serverId,
          serverName: g.serverId,
          revision: "v1",
          description: name,
          inputSchema: { type: "object", properties: {} },
        })),
      ),
    async call(
      _scope: McpGrant[],
      server: string,
      tool: string,
      args: Record<string, unknown>,
    ) {
      calls.push(tool + ":" + String(args.modelId ?? args.id ?? ""));
      if (tool === "read_paper") {
        assert.equal(server, "arxiv");
        assert.equal(args.id, paperId);
        return {
          items: [
            {
              title: "Original methods",
              text: "Title: Original methods\nAbstract: a method",
              level: "abstract" as const,
              entityId: "arxiv:2401.00001",
              revision: paperId,
              uri: "https://arxiv.org/abs/" + paperId,
              retrievedAt: 200,
            },
          ],
        };
      }
      if (tool === "search_models")
        return {
          items: [newcomer, alternative].map((id) => ({
            level: "lead" as const,
            entityId: "hf:" + id,
            title: id,
            text: "Search result",
            uri: "https://huggingface.co/" + id,
            retrievedAt: 200,
          })),
        };
      const repo = String(args.modelId),
        revision = "b".repeat(40),
        uri =
          "https://huggingface.co/" + repo + "/blob/" + revision + "/README.md";
      return {
        items: [
          {
            level: "full-text" as const,
            entityId: "hf:" + repo,
            revision,
            title: repo,
            text:
              "Card for " +
              repo +
              " cites https://arxiv.org/abs/" +
              (repo === modelId ? "2401.09999" : paperId),
            uri,
            retrievedAt: 200,
          },
          {
            level: "metadata" as const,
            entityId: "hf:" + repo,
            revision,
            title: repo + " metadata",
            text: "cardData.license: mit",
            uri: uri + "?metadata",
            retrievedAt: 200,
            hubMetadata: { license: ["mit"] },
          },
        ],
      };
    },
  };
  let turn = 0;
  const provider = (async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const offered = body.tools.map(
      (t: { function: { name: string } }) => t.function.name,
    );
    turn++;
    let name: string, args: unknown;
    if (turn === 1) {
      assert.ok(
        body.messages.some((m: { content: string }) =>
          m.content.includes("hf:" + modelId),
        ),
      );
      name = "mcp_0_search_models";
      args = { query: "multilingual models" };
    } else if (turn === 2) {
      name = "mcp_1_read_model_card";
      args = { modelId: newcomer };
      assert.deepEqual(offered, [name]);
    } else if (turn === 3) {
      name = "mcp_1_read_model_card";
      args = { modelId: alternative };
    } else if (turn === 4) {
      name = "save_shortlist";
      args = { candidates: '[{"name":"fixture/atlas" malformed]' };
    } else {
      assert.ok(turn === 5 || turn === 6);
      name = "save_model_comparison";
      args = {
        modelIds: (turn === 5
          ? [modelId, newcomer, alternative]
          : [newcomer, alternative]
        ).join(", "),
        // A live provider supplied a paragraph about missing benchmark data
        // even with the full count. It must not invalidate the selected IDs.
        shortfallReason:
          "The retrieved papers do not report a comparable German lecture-note retrieval score. ".repeat(6),
      };
      assert.deepEqual(offered, [name]);
      assert.equal(body.tool_choice.function.name, name);
      if (turn === 6)
        assert.ok(
          body.messages.some((m: { content: string | null }) =>
            m.content?.includes("Select exactly 2 models."),
          ),
        );
    }
    // Nemotron sometimes emits a batch of terminal saves in one response.
    const toolCalls = Array.from({ length: turn === 6 ? 10 : 1 }, (_, i) => ({
      id: randomUUID(),
      type: "function",
      function: {
        name: i === 9 ? name + "</parameter" : name,
        arguments: JSON.stringify(args),
      },
    }));
    return Response.json({
      id: randomUUID(),
      choices: [
        {
          message: {
            content: null,
            tool_calls: toolCalls,
          },
        },
      ],
    });
  }) as typeof fetch;
  const data = new AgentStore();
  const config = {
    baseUrl: "https://integrate.api.nvidia.com/v1",
    apiKey: "fixture",
    model: "nvidia/test-nemotron",
  };
  data.state.tasks.push({
    ...taskInput.parse({
      notebookId: "book",
      title: "Watch",
      skillId: "autonomous-tools",
      prompt:
        "Compare two models for English and German retrieval. Verify their papers via arXiv.",
      dueAt: 1,
      repeatHours: 24,
      sourceIds: [],
      mcpSources: grants,
      verifiedShortlist: true,
    }),
    id: "task",
    createdAt: 0,
    status: "active",
    connection: config,
    shortlistBaseline: {
      runId: "old-run",
      candidates: modelComparison([record], run),
    },
  });
  await new AgentWorker(
    data,
    new SettingsStore(config),
    provider,
    undefined,
    undefined,
    undefined,
    undefined,
    registry,
  ).tick(1);
  const result = data.state.runs[0];
  assert.equal(result.status, "completed", result.error);
  assert.deepEqual(calls, [
    "read_model_card:" + modelId,
    "search_models:",
    "read_model_card:" + newcomer,
    "read_model_card:" + alternative,
    "read_paper:" + paperId,
  ]);
  assert.equal(result.shortlist?.requestedSize, 2);
  assert.equal(result.shortlist?.candidates.length, 2);
  assert.deepEqual(result.shortlist?.changes?.added, [
    "hf:" + newcomer,
    "hf:" + alternative,
  ]);
  assert.deepEqual(
    result.shortlist?.changes?.refreshedOutsideSelection?.map((c) => c.id),
    ["hf:" + modelId],
  );
  assert.deepEqual(result.shortlist?.changes?.unverified, []);
  assert.ok(
    result.shortlist?.changes?.changed.some(
      (c) => c.id === "hf:" + modelId && c.fields.includes("Revision"),
    ),
  );
  assert.ok(
    result.shortlist?.candidates.every((c) =>
      c.fields
        .find((f) => f.key.startsWith("Papers"))
        ?.observations[0].sourceUri.endsWith(paperId),
    ),
  );
  assert.ok(
    result.steps.some(
      (s) =>
        s.serverId === "arxiv" &&
        s.toolName === "read_paper" &&
        s.status === "succeeded",
    ),
  );
});
