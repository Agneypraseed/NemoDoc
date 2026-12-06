import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { snapshotSchema, type WorkspaceState } from "../src/workspace-types.ts";
import { snapshot } from "./fixtures/evidence-workspace.ts";
import { PostgresWorkspaceRepository } from "../server/workspace/repository.ts";

test("PostgreSQL rejects incompatible text encoding before migrations or imports", async () => {
  const repo = new PostgresWorkspaceRepository(
    "postgresql://localhost/not-used",
    "postgresql://localhost/not-used",
  );
  const query = mock.method(repo.pool, "query", async () => ({
    rows: [{ server_encoding: "WIN1252" }],
  }));
  try {
    await assert.rejects(
      repo.initialize(),
      /requires a UTF8 PostgreSQL database/,
    );
    assert.equal(query.mock.callCount(), 1);
    assert.equal(query.mock.calls[0].arguments[0], "SHOW server_encoding");
  } finally {
    query.mock.restore();
    await repo.close();
  }
});
test("shared PDF text removes NUL separators while preserving originals, page positions and Unicode", () => {
  const original = structuredClone(snapshot);
  original.sources[0].pages[0] = "Basis\0 α ∈ V";
  original.notes[0].text = "A\0 basis spans V";
  const approved = snapshotSchema.parse(original);
  assert.equal(approved.sources[0].pages[0], "Basis α ∈ V");
  assert.equal(approved.notes[0].text, "A basis spans V");
  assert.equal(approved.sources[0].pages.length, 2);
  assert.equal(original.sources[0].pages[0], "Basis\0 α ∈ V");
  assert.throws(() =>
    snapshotSchema.parse({ ...original, notebookId: "bad\0id" }),
  );
});

test("a failed PostgreSQL rollback discards its client and preserves the original read error", async (t) => {
  const repo = new PostgresWorkspaceRepository(
    "postgresql://localhost/not-used",
    "postgresql://localhost/not-used",
  );
  const failure = new Error("read failed");
  const query = t.mock.fn(async (sql: string) => {
    if (sql === "ROLLBACK") throw new Error("connection lost during rollback");
    if (sql.startsWith("SELECT")) throw failure;
  });
  const release = t.mock.fn();
  t.mock.method(repo.pool, "connect", async () => ({ query, release }));
  try {
    await assert.rejects(repo.read("fixture"), (error) => error === failure);
    assert.deepEqual(
      query.mock.calls.map((call) => call.arguments[0]),
      [
        "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
        "SELECT * FROM workspace_notebooks WHERE id=$1",
        "ROLLBACK",
      ],
    );
    assert.deepEqual(
      release.mock.calls.map((call) => call.arguments),
      [[true]],
    );
  } finally {
    await repo.close();
  }
});

test("PostgreSQL writes changed entity IDs and preserves unchanged approval keys", async (t) => {
  const repo = new PostgresWorkspaceRepository(
    "postgresql://localhost/not-used",
    "postgresql://localhost/not-used",
  );
  const receipt: WorkspaceState["receipts"][number] = {
    key: "approval-key",
    proposalId: "proposal",
    revision: 1,
    actionIds: [],
    at: 1,
  };
  const material: WorkspaceState["materials"][number] = {
    id: "material",
    kind: "guide",
    title: "Guide",
    content: "",
    items: [],
    citations: [],
    createdAt: 1,
  };
  const query = t.mock.fn(async (sql: string, _values?: unknown[]) => ({
    rows:
      sql === "SELECT * FROM workspace_notebooks WHERE id=$1"
        ? [{ title: "Fixture", revision: "1", approved_at: 1, plan: "" }]
        : sql.startsWith("SELECT payload FROM workspace_approvals ")
          ? [{ payload: receipt }]
          : [],
  }));
  t.mock.method(repo.pool, "connect", async () => ({
    query,
    release: () => {},
  }));
  try {
    await repo.transaction("fixture", (state) =>
      state.materials.push(material),
    );
    const calls = query.mock.calls.map((call) => call.arguments);
    assert.deepEqual(
      calls.find(([sql]) =>
        sql.startsWith("DELETE FROM workspace_approvals "),
      )?.[1],
      ["fixture", [receipt.key]],
    );
    assert.equal(
      calls.some(([sql]) => sql.startsWith("INSERT INTO workspace_approvals ")),
      false,
    );
    assert.deepEqual(
      calls.find(([sql]) =>
        sql.startsWith("INSERT INTO workspace_materials "),
      )?.[1],
      ["fixture", material.id, JSON.stringify(material)],
    );
    assert.equal(calls.at(-1)?.[0], "COMMIT");
  } finally {
    await repo.close();
  }
});
