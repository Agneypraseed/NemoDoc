import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { McpResearchRegistry } from "../server/mcp/registry.ts";
import { requirePublicHttps } from "../server/mcp/network.ts";
import { publicAddress } from "../server/workspace/web-research.ts";
import { createMcpFixture } from "./fixtures/mcp-transport.ts";

test("a custom MCP catalog requires both connection and task grants and detects schema drift", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "nemodoc-mcp-"));
  try {
    const file = path.join(dir, "mcp.json"),
      f = createMcpFixture();
    const registry = new McpResearchRegistry(file, f.fetcher);
    const c = registry.save({
      name: "Public records",
      endpoint: "https://mcp.example.org/",
      auth: "token",
      token: "test-only-token",
    });
    const tested = await registry.test(c.id);
    assert.deepEqual(
      tested.tools.map((t) => t.name),
      ["read_record"],
    );
    assert.deepEqual(tested.permittedTools, []);
    const permitted = registry.permit(c.id, ["read_record"]);
    const grants = [
      {
        serverId: c.id,
        revision: permitted.revision,
        toolNames: ["read_record"],
      },
    ];
    const signal = AbortSignal.timeout(15000);
    await assert.rejects(
      registry.call(grants, c.id, "write_record", {}, signal),
      /outside/,
    );
    const count = f.requests.length;
    await assert.rejects(
      registry.call(grants, c.id, "read_record", { id: 13 }, signal),
      /schema/,
    );
    assert.equal(f.requests.length, count);
    const result = await registry.call(
      grants,
      c.id,
      "read_record",
      { id: "atlas" },
      signal,
    );
    assert.equal(result.items[0].level, "full-text");
    assert.match(result.items[0].text, /multilingual retrieval/);
    assert.equal(result.items[0].url, "https://mcp.example.org/records/atlas");
    const restarted = new McpResearchRegistry(file, f.fetcher);
    assert.deepEqual(restarted.tools(grants), registry.tools(grants));
    assert.doesNotMatch(JSON.stringify(restarted.list()), /test-only-token/);
    assert.ok(readFileSync(file, "utf8").includes("test-only-token"));
    f.toolDescription = "A different research capability";
    const before = f.requests.filter(
      (r) => r.body?.method === "tools/call",
    ).length;
    await assert.rejects(
      registry.call(grants, c.id, "read_record", { id: "atlas" }, signal),
      /permissions changed/,
    );
    assert.equal(
      f.requests.filter((r) => r.body?.method === "tools/call").length,
      before,
    );
    assert.throws(() => registry.tools(grants), /permissions changed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("custom MCP discovery stays uncitable and a single opened catalog record keeps its provenance", async () => {
  const f = createMcpFixture();
  f.customToolNames = ["read_record", "getSearchResults", "catalog"];
  const registry = new McpResearchRegistry(undefined, f.fetcher);
  const c = registry.save({
    name: "Public catalog",
    endpoint: "https://mcp.example.org/",
    auth: "none",
  });
  await registry.test(c.id);
  const { revision } = registry.permit(c.id, f.customToolNames);
  const grants = [{ serverId: c.id, revision, toolNames: f.customToolNames }];
  const invoke = async (name: string) =>
    (
      await registry.call(
        grants,
        c.id,
        name,
        { id: "atlas" },
        AbortSignal.timeout(15000),
      )
    ).items;
  const record = {
    title: "Atlas",
    uri: "urn:public-catalog:atlas",
    url: "https://mcp.example.org/records/atlas?edition=2",
    excerpt: "Atlas covers two languages.",
    revision: "edition-2",
    level: "abstract",
  };
  const structured = { items: [record] };
  for (const source of [
    { structuredContent: structured, content: [] },
    { content: [{ type: "text" as const, text: JSON.stringify(structured) }] },
    {
      structuredContent: structured,
      content: [
        { type: "text" as const, text: JSON.stringify(structured, null, 2) },
      ],
    },
  ]) {
    f.customResult = source;
    const items = await invoke("read_record");
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], {
      level: "abstract",
      title: record.title,
      uri: record.uri,
      url: record.url,
      text: record.excerpt,
      revision: record.revision,
      retrievedAt: items[0].retrievedAt,
    });
    for (const name of ["getSearchResults", "catalog"]) {
      const [lead] = await invoke(name);
      assert.equal(lead.level, "lead");
      assert.equal(lead.uri, record.uri);
      assert.equal(lead.revision, undefined);
    }
  }

  f.customResult = {
    content: [
      {
        type: "resource",
        resource: {
          uri: record.url,
          mimeType: "text/plain",
          text: record.excerpt,
        },
      },
    ],
  };
  const [hit] = await invoke("getSearchResults");
  assert.equal(hit.level, "lead");
  assert.equal(hit.url, record.url);
  f.customResult = {
    structuredContent: {
      items: [{ title: "Atlas", url: record.url, text: record.excerpt }],
    },
    content: [],
  };
  const [opened] = await invoke("read_record");
  assert.equal(opened.level, "metadata");
  assert.equal(
    opened.revision,
    "sha256:" + createHash("sha256").update(record.excerpt).digest("hex"),
  );
  f.customResult = {
    structuredContent: {
      items: [record, { ...record, uri: "urn:public-catalog:other" }],
    },
    content: [],
  };
  assert.deepEqual(
    (await invoke("read_record")).map((i) => i.level),
    ["lead", "lead"],
  );

  f.customResult = {
    structuredContent: {
      items: [
        { ...record, uri: "https://localhost/catalog" },
        { ...record, url: "https://mcp.example.org/?access_token=conceal-me" },
        { ...record, url: "https://mcp.example.org/#access_token=conceal-me" },
        { ...record, level: "not-a-level" },
      ],
    },
    content: [],
  };
  const rejected = await invoke("read_record");
  assert.ok(
    rejected.length &&
      rejected.every((item) => item.level === "lead" && !item.url),
  );
  assert.doesNotMatch(JSON.stringify(rejected), /localhost|conceal-me/);
  f.customResult = {
    structuredContent: { unexpected: "catalog message", token: "conceal-me" },
    content: [],
  };
  const [unclassified] = await invoke("read_record");
  assert.equal(unclassified.level, "lead");
  assert.match(unclassified.text, /catalog message/);
  assert.doesNotMatch(unclassified.text, /conceal-me/);
  f.customResult = {
    content: [
      { type: "text", text: "A loose description." },
      { type: "resource_link", name: "Linked record", uri: record.url },
    ],
  };
  const [description, link] = await invoke("read_record");
  assert.equal(description.level, "lead");
  assert.equal(link.level, "lead");
  assert.equal(link.url, record.url);
});

test("Hub discovery is a lead and a model-card quotation resolves to its immutable revision", async () => {
  const f = createMcpFixture();
  const registry = new McpResearchRegistry(undefined, f.fetcher);
  const c = await registry.test("huggingface");
  f.requireSearchTags = true;
  const grants = [
    { serverId: c.id, revision: c.revision, toolNames: c.permittedTools },
  ];
  const invoke = (name: string, input: Record<string, unknown>) =>
    registry.call(grants, c.id, name, input, AbortSignal.timeout(15000));
  const [lead] = (
    await invoke("search_models", {
      query: "multilingual embedding model English German lecture notes",
    })
  ).items;
  assert.equal(lead.level, "lead");
  const secondSearch = f.requests.filter(
    (r) => r.body?.params?.arguments?.operations?.[0]?.cmd === "search",
  )[1].body.params.arguments.operations[0];
  assert.deepEqual(secondSearch.args, [
    "hf://models",
    "--tag",
    "sentence-similarity",
    "--tag",
    "de",
    "--tag",
    "en",
    "--sort",
    "downloads",
    "--limit",
    "5",
  ]);
  const [original, metadata] = (
    await invoke("read_model_card", { modelId: lead.title })
  ).items;
  assert.equal(original.level, "full-text");
  assert.equal(original.revision, "a".repeat(40));
  assert.equal(metadata.level, "metadata");
  assert.equal(metadata.revision, original.revision);
  assert.equal(metadata.entityId, original.entityId);
  assert.match(metadata.text, /cardData\.license: mit/);
  assert.match(metadata.text, /123456 parameters/);
  assert.deepEqual(metadata.hubMetadata, {
    license: ["mit"],
    languages: ["de", "en"],
    parameterCount: 123456,
    paperIds: ["2401.00001"],
    benchmarkResults: [
      {
        benchmark: "Synthetic retrieval",
        language: "de",
        split: "test",
        metric: "ndcg_at_10",
        value: 0.81,
      },
    ],
  });
  assert.match(
    metadata.text,
    /Synthetic retrieval · language: de · split: test · ndcg_at_10: 0\.81/,
  );
  f.license = "apache-2.0";
  const [updated] = (await invoke("read_model_card", { modelId: lead.title }))
    .items;
  assert.equal(updated.entityId, original.entityId);
  assert.notEqual(updated.revision, original.revision);
  assert.ok(original.url?.includes("/" + original.revision + "/"));
  assert.match(original.text, /license: mit/);
  await assert.rejects(
    invoke("read_model_card", {
      modelId: lead.title,
      revision: "f".repeat(40),
    }),
    /modelId alone/,
  );
  assert.match(updated.text, /apache-2.0/);
  assert.ok(
    f.requests.some(
      (r) => r.body?.params?.arguments?.operations?.[0]?.cmd === "cat",
    ),
  );
  await assert.rejects(invoke("hf_fs", { operations: [] }), /outside/);
});

test("arXiv returns discovery leads and version-checked abstract records with a shared request interval", async () => {
  const f = createMcpFixture();
  const times: number[] = [];
  const r = new McpResearchRegistry(undefined, (url, init) => {
    times.push(Date.now());
    return f.fetcher(url, init);
  });
  const c = await r.test("arxiv");
  const grants = [
    { serverId: c.id, revision: c.revision, toolNames: c.permittedTools },
  ];
  const signal = AbortSignal.timeout(15000);
  const [a, b] = await Promise.all([
    r.call(grants, c.id, "search_papers", { query: "evaluation" }, signal),
    r.call(grants, c.id, "read_paper", { id: "2401.00001v1" }, signal),
  ]);
  assert.equal(a.items[0].level, "lead");
  assert.equal(b.items[0].level, "abstract");
  assert.equal(b.items[0].revision, "2401.00001v1");
  assert.match(b.items[0].text, /synthetic multilingual retrieval/);
  assert.match(
    b.items[0].text,
    /Title: Atlas Retrieval\narXiv ID: 2401.00001v1/,
  );
  assert.ok(times[1] - times[0] >= 3000);
});

test("connections validate public HTTPS hosts and redact credentials on auth and rate-limit failures", async () => {
  for (const endpoint of [
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://[::ffff:127.0.0.1]/x",
    "https://localhost/x",
    "https://user:key@example.org",
    "http://example.org/x",
  ])
    assert.throws(() => requirePublicHttps(endpoint));
  for (const address of [
    "::1",
    "::ffff:127.0.0.1",
    "fd12::1",
    "fe80::1",
    "169.254.169.254",
  ])
    assert.equal(publicAddress(address), false);
  const f = createMcpFixture();
  const r = new McpResearchRegistry(undefined, f.fetcher);
  const c = r.save({
    name: "Private token",
    endpoint: "https://mcp.example.org",
    auth: "token",
    token: "secret-for-test",
  });
  for (const [code, message] of [
    [401, /authentication/],
    [429, /rate limit/],
  ] as const) {
    f.status = code;
    await assert.rejects(r.test(c.id), message);
  }
  assert.doesNotMatch(JSON.stringify(r.list()), /secret-for-test/);
});

test("an OAuth callback uses one protected resource, state, issuer and PKCE verifier", async () => {
  const fixture = createMcpFixture();
  const issuer = "https://auth.example.org";
  const resource = "https://mcp.example.org/";
  let challenge = "",
    exchanges = 0,
    authenticated = false;
  const registry = new McpResearchRegistry(undefined, async (url, init) => {
    const address = new URL(String(url));
    if (address.pathname.startsWith("/.well-known/oauth-protected-resource"))
      return Response.json({ resource, authorization_servers: [issuer] });
    if (address.origin === issuer && address.pathname.includes(".well-known"))
      return Response.json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        grant_types_supported: ["authorization_code"],
        authorization_response_iss_parameter_supported: true,
      });
    if (address.href === issuer + "/token") {
      const params = new URLSearchParams(String(init?.body));
      assert.equal(params.get("code"), "approved-code");
      assert.equal(params.get("resource"), resource);
      assert.equal(
        createHash("sha256")
          .update(params.get("code_verifier")!)
          .digest("base64url"),
        challenge,
      );
      exchanges++;
      return Response.json({
        access_token: "oauth-access-private",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    assert.equal(address.origin, new URL(resource).origin);
    authenticated ||=
      new Headers(init?.headers).get("authorization") ===
      "Bearer oauth-access-private";
    return fixture.fetcher(url, init);
  });
  const conn = registry.save({
    name: "OAuth records",
    endpoint: resource,
    auth: "oauth",
    clientId: "research-app",
  });
  const redirect = "http://127.0.0.1:3001/api/mcp/oauth/callback";
  const start = () =>
    registry
      .beginOAuth(conn.id, redirect)
      .then((r) => new URL(r.authorizationUrl));
  const invalid = await start();
  await assert.rejects(
    registry.finishOAuth(
      invalid.searchParams.get("state")!,
      "approved-code",
      "https://wrong.example.org",
    ),
  );
  assert.equal(exchanges, 0);
  const url = await start();
  assert.equal(url.origin, issuer);
  const state = url.searchParams.get("state")!;
  challenge = url.searchParams.get("code_challenge")!;
  assert.ok(challenge && state);
  assert.equal(url.searchParams.get("redirect_uri"), redirect);
  await assert.rejects(
    registry.finishOAuth("wrong-state", "approved-code", issuer),
  );
  await registry.finishOAuth(state, "approved-code", issuer);
  await assert.rejects(registry.finishOAuth(state, "approved-code", issuer));
  assert.equal(exchanges, 1);
  assert.equal(
    registry.list().find((x) => x.id === conn.id)?.hasCredential,
    true,
  );
  await registry.test(conn.id);
  assert.equal(authenticated, true);
  assert.doesNotMatch(
    JSON.stringify(registry.list()),
    /oauth-access-private|approved-code/,
  );
});
