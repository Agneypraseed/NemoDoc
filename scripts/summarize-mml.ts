import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { mmlCases } from "../tests/fixtures/mml-workspace.ts";

const reportSchema = z.object({
  model: z.string(),
  provider: z.string().optional(),
  backend: z.enum(["json", "postgres"]).optional(),
  revision: z.string(),
  date: z.string(),
  implementationCommit: z.string(),
  cases: z.array(
    z.object({
      id: z.string(),
      latencyMs: z.number().nonnegative(),
      checks: z
        .record(z.string(), z.boolean())
        .refine((v) => Object.keys(v).length > 0),
      instructionIssues: z.array(z.string()).optional(),
      run: z.object({ calls: z.number().int().nonnegative() }),
      manualReview: z
        .object({
          factualAccuracy: z.string().nullable().optional(),
          citationSupport: z.string().nullable().optional(),
        })
        .optional(),
    }),
  ),
});

export function summarizeMml(raw: unknown) {
  const live = reportSchema.parse(raw);
  const expected = new Set(mmlCases.map((c) => c.id));
  const actual = new Set(live.cases.map((c) => c.id));
  if (
    actual.size !== live.cases.length ||
    actual.size !== expected.size ||
    [...actual].some((id) => !expected.has(id))
  )
    throw new Error(
      "Supply exactly one result for every current MML study/security case.",
    );
  const passed = (c: (typeof live.cases)[number]) =>
    Object.values(c.checks).every(Boolean);
  const latencies = live.cases.map((c) => c.latencyMs).sort((a, b) => a - b);
  const percentile = (p: number) =>
    latencies[Math.ceil(latencies.length * p) - 1] / 1000;
  const audited = live.cases.filter((c) => c.instructionIssues !== undefined);
  const rows = live.cases.map(
    (c) =>
      `| ${c.id} | ${passed(c) ? "Pass" : "Fail"} | ${c.run.calls} | ${(c.latencyMs / 1000).toFixed(1)} | ${c.manualReview?.citationSupport ?? "Unscored"} |`,
  );
  return `# MML workflow evaluation

Model ${live.model}. Provider ${live.provider ?? "unrecorded"}. Backend ${live.backend ?? "unrecorded"}.
Fixture ${live.revision}. Started ${live.date}. Implementation commit ${live.implementationCommit}.

- ${live.cases.filter(passed).length}/${live.cases.length} structural passes.
- ${live.cases.reduce((n, c) => n + c.run.calls, 0)} reported model calls.
- Latency median ${percentile(0.5).toFixed(1)} seconds and p95 ${percentile(0.95).toFixed(1)} seconds.
- Instruction audit recorded for ${audited.length}/${live.cases.length} cases, with ${audited.filter((c) => !c.instructionIssues!.length).length} passing.

| Case | Structural | Model calls | Seconds | Citation support review |
| --- | --- | --- | --- | --- |
${rows.join("\n")}

Structural checks describe execution, reference integrity and approval behavior. Review generated claims against their cited passages before assigning factual accuracy or citation support. Missing review fields remain unscored.

This summary contains only the supplied evaluation's recorded results. Browser tests, database version, Docker execution, hosted CI, delivery stress and other batches require their own evidence.
`;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const filename = process.argv[2] ?? "output/evaluations/mml-live-final.json";
  const destination = process.argv[3] ?? "output/evaluations/mml-summary.md";
  const summary = summarizeMml(JSON.parse(readFileSync(filename, "utf8")));
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, summary);
  console.log(`Wrote ${destination}. Review source support before publishing.`);
}
