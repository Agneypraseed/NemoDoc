import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkRepository, protectedPaths } from "./check-repository.mjs";

test("the path guard protects local state and environment files even when ignore rules change", () => {
  assert.deepEqual(
    protectedPaths([
      "server/.ENV",
      "config/.env.release",
      "DATA/notes.zip",
      "output/example.md",
      "server/.env.example",
      "docs/data/reference.json",
      "docs/output.md",
      "docs/.environment",
    ]),
    [
      "server/.ENV",
      "config/.env.release",
      "DATA/notes.zip",
      "output/example.md",
    ],
  );
});

test("the check reads the Git index, including ignored files deliberately force-added", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "nemodoc-index-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: directory, stdio: "pipe" });
  git("init", "--quiet");
  writeFileSync(join(directory, ".gitignore"), "*.private\n");
  writeFileSync(join(directory, "my notes.private"), "synthetic fixture");
  writeFileSync(join(directory, ".env.example"), "SAMPLE=\n");
  git("add", "--", ".gitignore", ".env.example");
  assert.deepEqual(checkRepository(directory), []);
  git("add", "-f", "--", "my notes.private");
  assert.deepEqual(checkRepository(directory), ["my notes.private"]);
});
