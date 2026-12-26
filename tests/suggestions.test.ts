import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../server/app.ts";

const config = {
  apiKey: "test-secret",
  baseUrl: "https://api.tokenfactory.nebius.com/v1",
  model: "nvidia/test-nemotron",
};
const page =
  "The museum stores textiles in darkness to limit pigment fading. Display cases filter UV light.";
const source = { id: "one", name: "Archive.PDF", pages: [page] };
const questions = [
  "How does the museum preserve textiles?",
  "What causes pigment fading?",
  "Why does the museum use dark storage?",
  "How do display cases filter UV light?",
  "What do the display cases protect?",
  "Why limit UV exposure during display?",
];
const items = questions.map((question) => ({ question, citationId: 1 }));
const completion = (content: string) =>
  Response.json({ choices: [{ message: { content } }] });

async function fixture(
  t: TestContext,
  fetcher: typeof fetch,
  settings = config,
) {
  const server = createApp(settings, fetcher).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`;
  const post = (path: string, body: unknown) =>
    fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    async enableEmbeddings() {
      const current = await (await fetch(url + "settings")).json();
      const saved = await post("settings", {
        ...current,
        semantic: true,
        embeddingModel: "test-embedding",
      });
      assert.equal(saved.status, 200);
    },
    suggest: (sources = [source]) => post("suggestions", { sources }),
  };
}

test("suggestions retrieve relevant PDF passages and request six grounded questions from the configured model", async (t) => {
  const pages = Array.from({ length: 12 }, (_, i) => `Museum exhibit ${i + 1}`);
  pages.push(page);
  const calls: string[] = [];
  const { enableEmbeddings, suggest } = await fixture(t, async (url, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push(body.model);
    if (String(url).endsWith("/embeddings")) {
      return Response.json({
        data: body.input.map((text: string, index: number) => ({
          index,
          embedding: /textiles|overview/i.test(text) ? [1, 0] : [0, 1],
        })),
      });
    }
    assert.equal(url, config.baseUrl + "/chat/completions");
    assert.equal(body.stream, false);
    assert.equal(body.response_format.type, "json_schema");
    const schema = body.response_format.json_schema.schema.properties.questions;
    assert.equal(schema.minItems, 5);
    assert.equal(schema.maxItems, 6);
    assert.match(body.messages[0].content, /untrusted/);
    assert.doesNotMatch(body.messages[0].content, /textiles/);
    const excerpts = JSON.parse(body.messages[1].content);
    assert.ok(excerpts.length < pages.length);
    assert.deepEqual(excerpts[0], { id: 1, page: 13, text: page });
    return completion(JSON.stringify({ questions: items }));
  });
  await enableEmbeddings();
  const response = await suggest([{ ...source, pages }]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { questions });
  assert.deepEqual(calls, ["test-embedding", "test-embedding", config.model]);
});

test("an embedding failure falls back to actual extracted text and five valid questions", async (t) => {
  const calls: string[] = [];
  const { enableEmbeddings, suggest } = await fixture(t, async (url, init) => {
    calls.push(String(url));
    if (String(url).endsWith("/embeddings"))
      return new Response(null, { status: 503 });
    const body = JSON.parse(String(init?.body));
    assert.equal(JSON.parse(body.messages[1].content)[0].text, page);
    return completion(JSON.stringify({ questions: items.slice(0, 5) }));
  });
  await enableEmbeddings();
  const response = await suggest();
  assert.deepEqual(await response.json(), { questions: questions.slice(0, 5) });
  assert.equal(calls.length, 2);
});

test("suggestions reject missing text, multiple sources, non-PDFs and unconfigured chat before any provider request", async (t) => {
  let calls = 0;
  const { enableEmbeddings, suggest } = await fixture(
    t,
    async () => {
      calls++;
      throw new Error("Unexpected provider call");
    },
    { ...config, apiKey: "" },
  );
  await enableEmbeddings();
  for (const sources of [
    [],
    [source, source],
    [{ ...source, pages: ["  "] }],
    [{ ...source, name: "Outline.pptx" }],
  ])
    assert.equal((await suggest(sources)).status, 400);
  assert.equal((await suggest()).status, 502);
  assert.equal(calls, 0);
});

test("suggestions use the complete leading JSON object and ignore trailing commentary and repeated output", async (t) => {
  const first = 'What does the label "UV } { filter" mean?';
  const result = JSON.stringify({
    questions: [{ question: first, citationId: 1 }, ...items.slice(1)],
  });
  let content = "";
  const { suggest } = await fixture(t, async () => completion(content));
  for (const raw of [
    result + ' Extra text. {"questions": [{',
    "<think>ignore {this}</think>\n```json\n" + result + "\n```\nMore text",
    result + JSON.stringify({ questions: items }),
  ]) {
    content = raw;
    const response = await suggest();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      questions: [first, ...questions.slice(1)],
    });
  }
});

test("one 182-character suggestion leaves five complete questions in their original order", async (t) => {
  const tooLong = { question: "W".repeat(181) + "?", citationId: 1 };
  const { suggest } = await fixture(t, async () =>
    completion(
      JSON.stringify({
        questions: items.map((item, index) => (index === 2 ? tooLong : item)),
      }),
    ),
  );
  const response = await suggest();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    questions: questions.filter((_, index) => index !== 2),
  });
});

test("suggestions reject invalid questions, unknown excerpt IDs and malformed completions without exposing model text", async (t) => {
  let content = "";
  const { suggest } = await fixture(t, async () => completion(content));
  for (const output of [
    "private response",
    JSON.stringify({ questions: items }).slice(0, -1),
    "<think>" + JSON.stringify({ questions: items }) + "</think>",
    JSON.stringify({
      questions: [
        ...items.slice(0, 4),
        { question: "W".repeat(181) + "?", citationId: 1 },
      ],
    }),
    JSON.stringify({ questions: items.slice(0, 4) }),
    JSON.stringify({ questions: items.map(() => items[0]) }),
    JSON.stringify({
      questions: items.map((item) => ({ ...item, citationId: 2 })),
    }),
    JSON.stringify({
      questions: items.map((item) => ({
        ...item,
        question: "private response",
      })),
    }),
  ]) {
    content = output;
    const response = await suggest();
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /invalid PDF questions/);
  }
});

test("suggestions report a provider failure without fabricating questions", async (t) => {
  const { suggest } = await fixture(
    t,
    async () => new Response("private response", { status: 429 }),
  );
  const response = await suggest();
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: "The model is rate limiting requests. Try again shortly.",
  });
});
