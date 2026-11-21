import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeMml } from "../scripts/summarize-mml.ts";
import { mmlCases } from "./fixtures/mml-workspace.ts";

const report = () => ({
  model: "nvidia/test-nemotron",
  provider: "https://model.example.test/v1",
  backend: "json",
  revision: "synthetic-test",
  date: "2026-11-21T00:00:00Z",
  implementationCommit: "fixture",
  cases: mmlCases.map((c) => ({
    id: c.id,
    latencyMs: 1000,
    checks: { completed: true },
    run: { calls: 2 },
  })),
});

test("MML summaries use recorded provider/backend and leave missing review unscored", () => {
  const output = summarizeMml(report());
  assert.match(output, /Provider https:\/\/model.example.test\/v1/);
  assert.match(output, /Backend json/);
  assert.match(output, /Instruction audit recorded for 0\//);
  assert.match(output, /Unscored/);
  assert.doesNotMatch(
    output,
    /PostgreSQL 17\.9|101 unit|36 ordinary|Nebius connection/,
  );
});

test("MML summaries reject duplicate or incomplete case matrices", () => {
  const incomplete = report();
  incomplete.cases.pop();
  assert.throws(() => summarizeMml(incomplete), /every current/);
  const duplicate = report();
  duplicate.cases[0] = duplicate.cases[1];
  assert.throws(() => summarizeMml(duplicate), /every current/);
});
