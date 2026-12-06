import test from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { TraceStore } from "../server/trace-store.ts";
import type { TraceEvent } from "../src/trace-types.ts";

test("historical trace ranges, details and metrics remain complete beyond former limits", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "nemodoc-trace-history-"));
  try {
    const filename = path.join(directory, "events.jsonl");
    const events: TraceEvent[] = [];
    const oldId = randomUUID();
    for (let index = 0; index < 5003; index++) {
      const traceId = index === 0 ? oldId : randomUUID();
      events.push({
        eventId: randomUUID(),
        traceId,
        notebookId: "history",
        sequence: 1,
        at: index + 1,
        type: "trace.started",
        payload: {
          root: {
            traceId,
            notebookId: "history",
            name: "Synthetic trace",
            runner: "personal_agent",
            status: "completed",
            createdAt: index + 1,
          },
        },
      });
    }
    for (let index = 0; index < 10003; index++)
      events.push({
        eventId: randomUUID(),
        traceId: oldId,
        notebookId: "history",
        sequence: index + 2,
        at: 1,
        type: "model.request",
        payload: {},
      });
    writeFileSync(
      filename,
      events.map((event) => JSON.stringify(event)).join("\n") + "\n",
    );
    const store = new TraceStore(undefined, filename);
    assert.equal((await store.detail("history", oldId))?.traceId, oldId);
    assert.equal(await store.detail("foreign", oldId), undefined);
    const dashboard = await store.dashboard("history", 1, 1);
    assert.equal(dashboard.traces.length, 1);
    assert.equal(dashboard.traces[0].traceId, oldId);
    assert.equal(dashboard.truncated, false);
    assert.equal((await store.metrics("history", 0)).modelCalls, 10003);
    assert.equal((await store.metrics("history", 0)).totalRuns, 5003);
    assert.equal((await store.metrics("history", 0)).truncated, false);
    appendFileSync(
      filename,
      JSON.stringify({
        ...events[0],
        eventId: randomUUID(),
        sequence: 10005,
        type: "trace.finished",
        payload: { status: "failed", durationMs: 0 },
      }) + "\n",
    );
    assert.equal((await store.detail("history", oldId))?.status, "failed");
    assert.equal((await store.detail("history", oldId))?.durationMs, 0);
    const newer = Array.from({ length: 5000 }, (_, index) => {
      const traceId = randomUUID();
      return {
        ...events[0],
        eventId: randomUUID(),
        traceId,
        payload: {
          root: {
            ...(events[0].payload.root as object),
            traceId,
            createdAt: index + 5004,
          },
        },
      };
    });
    appendFileSync(
      filename,
      newer.map((event) => JSON.stringify(event)).join("\n") + "\n",
    );
    const limited = await store.metrics("history", 0);
    assert.equal(limited.totalRuns, 10000);
    assert.equal(limited.truncated, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("explicit trace deletion rejects active work and preserves other notebooks across restart", async (t) => {
  t.mock.method(console, "info", () => {});
  const directory = mkdtempSync(path.join(tmpdir(), "nemodoc-trace-delete-"));
  try {
    const filename = path.join(directory, "events.jsonl");
    const store = new TraceStore(undefined, filename);
    const trace = await store.start({
      traceId: randomUUID(),
      notebookId: "delete",
      name: "Active",
      runner: "personal_agent",
      status: "running",
      createdAt: 1,
    });
    await assert.rejects(store.clear("delete"), /active runs/);
    await trace.finish("completed");
    await store.start({
      traceId: randomUUID(),
      notebookId: "keep",
      name: "Keep",
      runner: "personal_agent",
      status: "completed",
      createdAt: 1,
    });
    await store.clear("delete");
    assert.equal((await store.list("delete")).length, 0);
    assert.equal((await store.list("keep")).length, 1);
    const restarted = new TraceStore(undefined, filename);
    assert.equal((await restarted.list("delete")).length, 0);
    assert.equal((await restarted.list("keep")).length, 1);
    await restarted.clear("delete");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("trace spool is redacted, incrementally readable, measurable, and restart safe", async (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "nemodoc-traces-"));
  const spool = path.join(directory, "agent-traces.jsonl");
  const secret = "nvidia-test-secret-do-not-store";
  const log = t.mock.method(console, "info", () => {});
  try {
    const store = new TraceStore(undefined, spool, () => [secret]);
    const traceId = randomUUID();
    const trace = await store.start({
      traceId,
      notebookId: "trace-fixture",
      runner: "evidence_workflow",
      name: "PCA research",
      status: "running",
      createdAt: Date.now(),
      metadata: { model: "nvidia/test-nemotron" },
    });
    const agent = await trace.span("Foundations researcher", "agent", {
      attributes: { agentId: "foundations" },
    });
    const model = await trace.span("Model request", "model_call", {
      parentSpanId: agent.spanId,
      attempt: 1,
    });
    await model.event("model.request", {
      configuredModel: "nvidia/test-nemotron",
      url: "https://gateway.example/v1/chat/completions",
      request: {
        messages: [
          { role: "user", content: `PCA in neural networks; key=${secret}` },
        ],
        analysis: "private reasoning must be omitted",
        api_key: secret,
      },
    });
    await trace.event("tool.call", {
      agentId: "foundations",
      tool: "read_passage",
      arguments: { sourceId: "mml", page: 12 },
      result: { excerpt: "The approved page excerpt is retained locally." },
    });
    await model.event("model.response", {
      status: 200,
      returnedModel: "nvidia/test-nemotron",
      requestId: "req-fixture",
      finishReason: "stop",
      promptTokens: 41,
      completionTokens: 17,
      response: {
        choices: [
          {
            message: {
              content:
                "hidden preamble before an orphaned tag\n</think>\nPCA projects onto principal directions [1]. <think>truncated private model reasoning",
              reasoning_content: "private model reasoning must be omitted",
            },
          },
        ],
      },
    });
    await model.finish("completed");
    await agent.finish("completed");
    await trace.finish("completed");

    assert.equal(store.status(), "degraded");
    const raw = readFileSync(spool, "utf8");
    assert.ok(raw.includes("PCA in neural networks"));
    assert.ok(raw.includes("approved page excerpt"));
    assert.ok(raw.includes("PCA projects onto principal directions"));
    assert.ok(!raw.includes(secret));
    assert.ok(!raw.includes("private reasoning"));
    assert.ok(!raw.includes("truncated private model reasoning"));
    assert.ok(!raw.includes("hidden preamble before an orphaned tag"));
    assert.ok(!raw.includes("reasoning_content"));

    const firstPage = await store.events("trace-fixture", traceId, 0, 3);
    assert.deepEqual(
      firstPage.events.map((event) => event.sequence),
      [1, 2, 3],
    );
    const secondPage = await store.events(
      "trace-fixture",
      traceId,
      firstPage.nextCursor,
      100,
    );
    assert.ok(secondPage.events.length > 0);
    assert.ok(
      secondPage.events.every((event) => event.sequence > firstPage.nextCursor),
    );
    const detail = await store.detail("trace-fixture", traceId);
    assert.equal(detail?.status, "completed");
    assert.ok(detail?.spans.every((span) => span.status === "completed"));
    const metrics = await store.metrics("trace-fixture");
    assert.equal(metrics.modelCalls, 1);
    assert.equal(metrics.toolCalls, 1);
    assert.equal(metrics.failureRate, 0);
    assert.equal(metrics.interruptionRate, 0);
    assert.equal(metrics.promptTokens, 41);
    assert.equal(metrics.completionTokens, 17);
    const dashboard = await store.dashboard("trace-fixture", 0, Date.now());
    assert.equal(dashboard.traces[0].models[0].model, "nvidia/test-nemotron");
    assert.equal(dashboard.traces[0].models[0].promptTokens, 41);
    assert.equal(log.mock.callCount(), 9);

    const interruptedId = randomUUID();
    const interrupted = await store.start({
      traceId: interruptedId,
      notebookId: "trace-fixture",
      runner: "personal_agent",
      name: "Interrupted manual task",
      status: "running",
      createdAt: Date.now(),
    });
    const openSpan = await interrupted.span("Scheduled agent", "agent");
    const recoveredStore = new TraceStore(undefined, spool, () => [secret]);
    await recoveredStore.markInterrupted(
      interruptedId,
      "trace-fixture",
      "Server stopped during this agent run.",
    );
    const recovered = await recoveredStore.detail(
      "trace-fixture",
      interruptedId,
    );
    assert.equal(recovered?.status, "interrupted");
    assert.equal(
      recovered?.spans.find((span) => span.spanId === openSpan.spanId)?.status,
      "interrupted",
    );
    assert.equal(
      recovered?.spans.find((span) => span.spanId === openSpan.spanId)
        ?.attributes.recoveredAfterRestart,
      true,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
