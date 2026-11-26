import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { privateRequestIsLocal } from "../server/private-access.ts";
import { registerPrivateAssistant } from "../server/private-assistant.ts";
import {
  closeLoopback,
  localModel,
  privateFact,
  privateOllamaFixture,
  serveLoopback,
} from "./private-ollama-fixture.ts";

test("private requests require a loopback peer at the dev proxy and API", () => {
  const headers = { host: "localhost:5173", origin: "http://localhost:5173" };
  for (const remoteAddress of ["127.0.0.1", "::1", "::ffff:127.0.0.1"])
    assert.equal(
      privateRequestIsLocal({ headers, socket: { remoteAddress } }),
      true,
    );
  assert.equal(
    privateRequestIsLocal({ headers, socket: { remoteAddress: "192.0.2.8" } }),
    false,
  );
});

test("private files use an installed local model with checked citations and fail closed on a changed connection", async () => {
  const app = express();
  registerPrivateAssistant(app);
  const runtime = await privateOllamaFixture();
  const api = await serveLoopback(app);
  const body = {
    port: runtime.port,
    model: localModel,
    question: "How many rain gauges?",
    sources: [{ id: "orchard", name: "orchard.txt", pages: [privateFact] }],
  };
  const post = (route: string, value: object, extra?: Record<string, string>) =>
    fetch(api.url + "/api/private-assistant/" + route, {
      method: "POST",
      headers: { "content-type": "application/json", ...extra },
      body: JSON.stringify(value),
    });
  try {
    const catalog = await post("models", { port: runtime.port });
    assert.equal(catalog.headers.get("cache-control"), "no-store");
    assert.deepEqual(await catalog.json(), { models: [localModel] });
    const success = await post("ask", body);
    assert.equal(success.status, 200);
    const generated = await success.json();
    assert.equal(
      generated.answer,
      "The synthetic orchard has 37 rain gauges [1].",
    );
    assert.deepEqual(generated.citations, [
      {
        id: 1,
        sourceId: "orchard",
        sourceName: "orchard.txt",
        page: 1,
        text: privateFact,
      },
    ]);
    assert.equal(runtime.observed.at(-1)?.path, "/api/chat");
    for (const call of runtime.observed.filter((r) => r.path !== "/api/tags")) {
      assert.equal(
        (call.body as { model: string }).model,
        localModel + ":local",
      );
    }
    assert.match(
      JSON.stringify(runtime.observed.at(-1)?.body),
      /37 rain gauges/,
    );
    assert.ok(
      runtime.observed.every((entry) => entry.authorization === undefined),
    );
    runtime.observed.length = 0;
    const nonLocalHeaders: Record<string, string>[] = [
      { origin: "https://remote.example" },
      { "x-forwarded-for": "127.0.0.1" },
    ];
    for (const headers of nonLocalHeaders) {
      const denied = await post("ask", body, headers);
      assert.equal(denied.status, 403);
    }
    assert.equal(
      (await post("ask", { ...body, baseUrl: "https://remote.example" }))
        .status,
      400,
    );
    assert.equal(runtime.observed.length, 0);
    runtime.behavior.remote = true;
    assert.equal((await post("ask", body)).status, 502);
    assert.ok(
      !runtime.observed.some((entry) =>
        JSON.stringify(entry.body ?? {}).includes(privateFact),
      ),
    );
    runtime.behavior.remote = false;
    runtime.behavior.redirect = true;
    assert.equal((await post("ask", body)).status, 502);
    assert.ok(
      !runtime.observed.some((entry) => entry.path === "/other-service"),
    );
  } finally {
    await closeLoopback(api.server);
    await closeLoopback(runtime.server);
  }
});
