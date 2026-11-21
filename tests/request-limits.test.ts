import assert from "node:assert/strict";
import test from "node:test";
import { apiSourceJSON } from "../src/lib/api.ts";
import { streamChat } from "../src/lib/chat.ts";
import { sourceRequestBody, jsonRequestBody } from "../src/lib/request-body.ts";
import {
  MAX_JSON_REQUEST_BYTES,
  MAX_PAGE_TEXT_LENGTH,
  MAX_REQUEST_SOURCES,
} from "../src/request-limits.ts";

test("chat, search and study reject oversized source selections before sending", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  const sources = Array.from({ length: MAX_REQUEST_SOURCES }, (_, index) => ({
    id: String(index),
    name: `Source ${index}`,
    pages: ["Excerpt"],
  }));
  assert.deepEqual(JSON.parse(sourceRequestBody({ sources })!), { sources });

  const overLimit = { sources: [...sources, { ...sources[0], id: "extra" }] };
  for (const path of ["/api/search", "/api/study"])
    await assert.rejects(
      apiSourceJSON(path, overLimit),
      /Select up to 30 sources/,
    );
  await assert.rejects(
    streamChat(
      overLimit,
      new AbortController().signal,
      () => {},
      () => {},
    ),
    /Select up to 30 sources/,
  );
  assert.throws(
    () =>
      sourceRequestBody({
        sources: [
          { ...sources[0], pages: ["x", "y".repeat(MAX_PAGE_TEXT_LENGTH + 1)] },
        ],
      }),
    /Page or slide 2 exceeds/,
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test("the request size limit counts serialized UTF-8 bytes", () => {
  const text = "頁".repeat((MAX_JSON_REQUEST_BYTES - 3) / 3);
  assert.doesNotThrow(() => jsonRequestBody(text));
  assert.throws(() => jsonRequestBody(text + "頁"), /exceeds 12 MB/);
});
