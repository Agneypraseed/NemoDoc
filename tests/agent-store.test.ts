import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { AgentStore } from "../server/agent-store.ts";

function fixture(t: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "nemodoc-store-"));
  const filename = path.join(directory, "agent.json");
  const store = new AgentStore(filename);
  store.flush();
  const before = fs.readFileSync(filename, "utf8");
  store.state.plans = [
    { notebookId: "test", text: "Latest observation", updatedAt: 1 },
  ];
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return { directory, filename, store, before };
}

test("a transient Windows rename lock preserves the previous state until the synchronous save succeeds", (t) => {
  const { directory, filename, store, before } = fixture(t);
  const rename = fs.renameSync;
  const staged = new Set<string>();
  const failures = ["EPERM", "EBUSY"];
  fs.writeFileSync(filename + ".tmp", "unrelated file");
  t.mock.method(os, "platform", () => "win32");
  const calls = t.mock.method(
    fs,
    "renameSync",
    (source: string, target: string) => {
      staged.add(source);
      assert.equal(target, filename);
      assert.equal(fs.readFileSync(target, "utf8"), before);
      assert.deepEqual(
        JSON.parse(fs.readFileSync(source, "utf8")).plans,
        store.state.plans,
      );
      const code = failures.shift();
      if (code) throw Object.assign(new Error("locked"), { code });
      rename(source, target);
    },
  );
  syncBuiltinESMExports();
  store.flush();
  assert.equal(calls.mock.callCount(), 3);
  assert.equal(staged.size, 1);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(filename, "utf8")).plans,
    store.state.plans,
  );
  assert.equal(fs.readFileSync(filename + ".tmp", "utf8"), "unrelated file");
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "agent.json",
    "agent.json.tmp",
  ]);
});

for (const [platform, code, expectedCalls] of [
  ["win32", "EPERM", 4],
  ["win32", "EXDEV", 1],
  ["linux", "EPERM", 1],
] as const) {
  test(`a persistent ${platform} ${code} rename error leaves the previous store intact`, (t) => {
    const { directory, filename, store, before } = fixture(t);
    const error = Object.assign(new Error("replacement failed"), { code });
    t.mock.method(os, "platform", () => platform);
    const calls = t.mock.method(fs, "renameSync", () => {
      throw error;
    });
    syncBuiltinESMExports();
    assert.throws(
      () => store.flush(),
      (thrown) => thrown === error,
    );
    assert.equal(calls.mock.callCount(), expectedCalls);
    assert.equal(fs.readFileSync(filename, "utf8"), before);
    assert.deepEqual(fs.readdirSync(directory), ["agent.json"]);
  });
}

test("a staging write error propagates before any rename and discards the partial file", (t) => {
  const { directory, filename, store, before } = fixture(t);
  const write = fs.writeFileSync;
  const error = Object.assign(new Error("out of space"), { code: "ENOSPC" });
  t.mock.method(fs, "writeFileSync", (fd: number) => {
    write(fd, "{");
    throw error;
  });
  const renames = t.mock.method(fs, "renameSync");
  syncBuiltinESMExports();
  assert.throws(
    () => store.flush(),
    (thrown) => thrown === error,
  );
  assert.equal(renames.mock.callCount(), 0);
  assert.equal(fs.readFileSync(filename, "utf8"), before);
  assert.deepEqual(fs.readdirSync(directory), ["agent.json"]);
});
