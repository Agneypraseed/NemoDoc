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
    flashcard: (quote: string) => post("flashcard", { quote }),
    summarize: (sections: unknown, sources = [source]) =>
      post("section-summaries", { sections, sources }),
    async enableEmbeddings() {
      const current = await (await fetch(url + "settings")).json();
      const saved = await post("settings", {
        ...current,
        semantic: true,
        embeddingModel: "test-embedding",
      });
      assert.equal(saved.status, 200);
    },
    suggest: (sources = [source], startPage?: number) =>
      post("suggestions", { sources, startPage }),
  };
}

test("a section opening excludes text before its heading on a shared page", async (t) => {
  const { summarize } = await fixture(t, async (_, init) => {
    const body = JSON.parse(String(init?.body));
    const [section] = JSON.parse(body.messages[1].content);
    assert.deepEqual(section.excerpts, [
      { page: 1, text: "2.1 Seagrass Seagrass grows in shallow water." },
    ]);
    return completion(
      JSON.stringify({
        summaries: [
          {
            id: 1,
            summary:
            "Seagrass grows in shallow water. Unfinished " + "text ".repeat(65),
          },
        ],
      }),
    );
  });
  const response = await summarize(
    [{ title: "2.1 Seagrass", start: 1, end: 1 }],
    [
      {
        ...source,
        pages: [
          "2.1 Seagrass   30\nPrevious topic text.\n2.1 Seagrass\nSeagrass grows in shallow water.",
        ],
      },
    ],
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    summaries: [
      { start: 1, end: 1, summary: "Seagrass grows in shallow water." },
    ],
  });
});

test("section summaries batch separate, overlapping PDF ranges and restore request order from model IDs", async (t) => {
  const sections = [
    { title: "Textiles", start: 2, end: 3 },
    { title: "Dyes", start: 3, end: 3 },
  ];
  const dye = "Turmeric gives fabric a golden hue.";
  const pages = ["private preface", page, dye, "private appendix"];
  const chapter = "Dark storage limits pigment fading.";
  const child = "Turmeric produces a golden dye.";
  let calls = 0;
  const { summarize } = await fixture(t, async (url, init) => {
    calls++;
    const body = JSON.parse(String(init?.body));
    assert.equal(url, config.baseUrl + "/chat/completions");
    assert.equal(body.model, config.model);
    assert.equal(body.response_format.json_schema.name, "section_summaries");
    assert.match(body.messages[0].content, /untrusted/);
    assert.deepEqual(JSON.parse(body.messages[1].content), [
      {
        id: 1,
        title: "Textiles",
        excerpts: [
          { page: 2, text: page },
          { page: 3, text: dye },
        ],
      },
      { id: 2, title: "Dyes", excerpts: [{ page: 3, text: dye }] },
    ]);
    return completion(
      JSON.stringify({
        summaries: [
          { id: 2, summary: child },
          { id: 1, summary: chapter },
        ],
      }) + " trailing text",
    );
  });
  const response = await summarize(sections, [{ ...source, pages }]);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    summaries: [
      { start: 2, end: 3, summary: chapter },
      { start: 3, end: 3, summary: child },
    ],
  });
  assert.equal(calls, 1);
});

test("summary retrieval keeps long sections bounded and falls back when embeddings fail", async (t) => {
  const pages = Array.from({ length: 20 }, (_, i) =>
    `Textile sample ${i}.`.repeat(100),
  );
  const summary = "The archive includes textile samples.";
  const { enableEmbeddings, summarize } = await fixture(
    t,
    async (url, init) => {
      if (String(url).endsWith("/embeddings"))
        return new Response(null, { status: 503 });
      const body = JSON.parse(String(init?.body));
      const [section] = JSON.parse(body.messages[1].content);
      assert.equal(section.excerpts.length, 3);
      assert.ok(section.excerpts[0].page < section.excerpts[2].page);
      for (const excerpt of section.excerpts)
        assert.ok(excerpt.text.length <= 1200);
      return completion(JSON.stringify({ summaries: [{ id: 1, summary }] }));
    },
  );
  await enableEmbeddings();
  const response = await summarize(
    [{ start: 1, end: 20, title: "Textiles" }],
    [{ ...source, pages }],
  );
  assert.deepEqual(await response.json(), {
    summaries: [{ start: 1, end: 20, summary }],
  });
});

test("summary requests reject invalid sources, ranges and missing text before opening a provider connection", async (t) => {
  const one = { start: 1, end: 1, title: "Museums" };
  const two = { ...one, start: 2, end: 2 };
  let calls = 0;
  const { summarize, enableEmbeddings } = await fixture(
    t,
    async () => {
      calls++;
      throw new Error("Unexpected provider call");
    },
    { ...config, apiKey: "" },
  );
  await enableEmbeddings();
  for (const sections of [
    [],
    [one, one],
    [two],
    [{ ...one, end: 2 }],
    [{ ...one, start: 0 }],
    [{ ...one, title: " " }],
    [{ ...one, start: 1.5 }],
  ])
    assert.equal((await summarize(sections)).status, 400);
  for (const sources of [
    [],
    [source, source],
    [{ ...source, name: "Deck.pptx" }],
  ]) {
    assert.equal((await summarize([one], sources)).status, 400);
  }
  const book = [{ ...source, pages: [page, " ", page, page, page] }];
  assert.equal((await summarize([two], book)).status, 400);
  assert.equal(
    (await summarize([{ ...one, start: 3, end: 2 }], book)).status,
    400,
  );
  assert.equal(
    (
      await summarize(
        [1, 2, 3, 4, 5].map((end) => ({ ...one, end })),
        book,
      )
    ).status,
    400,
  );
  assert.equal((await summarize([one])).status, 502);
  assert.equal(calls, 0);
});

test("section summaries reject extra, missing or duplicate IDs and invalid summaries without returning raw model text", async (t) => {
  let content = "";
  const { summarize } = await fixture(t, async () => completion(content));
  const first = { id: 1, summary: "Private result." };
  const second = { ...first, id: 2 };
  for (const summaries of [
    [first],
    [first, first],
    [first, { ...second, id: 3 }],
    [first, second, second],
    [first, { ...second, summary: " " }],
    [first, { ...second, summary: "x".repeat(321) }],
  ]) {
    content = JSON.stringify({ summaries });
    const response = await summarize(
      [
        { start: 1, end: 1, title: "Museum" },
        { start: 2, end: 2, title: "Archive" },
      ],
      [{ ...source, pages: [page, page] }],
    );
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      error: "The model returned invalid section summaries. Try again.",
    });
  }
});

test("section suggestions retain the original PDF page numbers for the model", async (t) => {
  const { suggest } = await fixture(t, async (_, init) => {
    const body = JSON.parse(String(init?.body));
    assert.match(body.messages[0].content, /this section/i);
    assert.deepEqual(JSON.parse(body.messages[1].content), [
      { id: 1, page: 17, text: page },
    ]);
    return completion(JSON.stringify({ questions: items }));
  });
  assert.equal((await suggest([source], 0)).status, 400);
  assert.deepEqual(await (await suggest([source], 17)).json(), { questions });
});

test("a flashcard uses only the selected passage and validates the model output", async (t) => {
  const card = { question: "Why is UV filtered?", answer: "To reduce fading." };
  let output = JSON.stringify(card) + " trailing text";
  let calls = 0;
  const { flashcard } = await fixture(t, async (url, init) => {
    calls++;
    assert.equal(url, config.baseUrl + "/chat/completions");
    const body = JSON.parse(String(init?.body));
    assert.match(body.messages[0].content, /untrusted/);
    assert.deepEqual(JSON.parse(body.messages[1].content), { quote: page });
    assert.equal(body.response_format.json_schema.name, "passage_flashcard");
    return completion(output);
  });
  assert.equal((await flashcard(" ")).status, 400);
  assert.equal((await flashcard("x".repeat(12001))).status, 400);
  assert.equal(calls, 0);
  assert.deepEqual(await (await flashcard(page)).json(), card);
  output = JSON.stringify({ ...card, answer: " " });
  assert.equal((await flashcard(page)).status, 502);
});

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
