import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { citationIssues, citationReferences } from "../../src/lib/citations.ts";
import type { AgentRun } from "../../src/agent-types.ts";
import { withLiveResearchApp, inspectLiveResult } from "./live-use-case-app";
import {
  prepareLiveNotebook,
  startLiveNotebookTask,
  saveLiveNotebookReport,
} from "./live-notebook-task";

test.skip(
  process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1",
  "Requires live Nebius inference.",
);

function citedPages(run: AgentRun) {
  expect(citationIssues(run.answer, run.citations)).toEqual([]);
  const cited = citationReferences(run.answer, run.citations);
  return [
    ...new Set(
      run.citations.filter((c) => cited.includes(c.id)).map((c) => c.page),
    ),
  ].sort();
}

test("knowledge workflow turns the desk handbook into a reusable, cited Studio guide", async ({
  browser,
}) => {
  await withLiveResearchApp(browser, async ({ page, api, directory }) => {
    const title = "Train the map library desk staff";
    await prepareLiveNotebook(page, api, title, [
      {
        name: "Map desk handbook.pdf",
        pages: [
          "SYNTHETIC MAP LIBRARY HANDBOOK. Standard map loans are due after 14 calendar days. Oversize atlas loans are due after 3 calendar days. These rules apply only to this demonstration library.",
          "SYNTHETIC MAP LIBRARY HANDBOOK. When a wet map is returned, place it flat on the drying rack and notify the collections lead. Do not roll or reshelve a wet map.",
        ],
      },
    ]);
    const id = await startLiveNotebookTask(page, api, {
      title,
      prompt:
        "Train a new volunteer for this map desk. Save a short study guide on both loan deadlines and the wet-map return procedure. Give the same practical desk reference in your final report with page citations.",
      instructions:
        "Read the handbook. Save one guide with inline numeric citations in its content. Then answer using original page citations beside each rule.",
    });
    const run = await inspectLiveResult(page, api, id, title);
    expect(run.materials).toHaveLength(1);
    const guide = run.materials.find((m) => m.kind === "guide");
    expect(guide).toBeDefined();
    for (const text of [run.answer, guide!.content]) {
      expect(text).toMatch(/14\s+(?:calendar\s+)?days/i);
      expect(text).toMatch(/3\s+(?:calendar\s+)?days/i);
      expect(text).toMatch(/drying rack/i);
      expect(text).toMatch(/collections lead/i);
    }
    expect(citedPages(run)).toEqual([1, 2]);
    const materialRefs = citationReferences(guide!.content, guide!.citations);
    expect(
      guide!.citations
        .filter((c) => materialRefs.includes(c.id))
        .map((c) => c.page),
    ).toEqual(expect.arrayContaining([1, 2]));
    await saveLiveNotebookReport(page, run, directory);
    await page
      .locator(".agent-result summary")
      .filter({ hasText: guide!.title })
      .click();
    await page
      .getByRole("button", { name: "Save to Studio", exact: true })
      .click();
    await page.getByRole("button", { name: "Studio", exact: true }).click();
    await page
      .getByRole("combobox", { name: "Saved study material" })
      .selectOption({ label: guide!.title + " · guide" });
    await expect(
      page.getByRole("heading", { name: guide!.title, exact: true }).first(),
    ).toBeVisible();
  });
});

test("verified research pipeline reconciles a superseded claim with the signed count and decision rule", async ({
  browser,
}) => {
  await withLiveResearchApp(browser, async ({ page, api, directory }) => {
    const title = "Verify the map catalog recount";
    await prepareLiveNotebook(page, api, title, [
      {
        name: "Catalog audit packet.pdf",
        pages: [
          "SYNTHETIC CATALOG AUDIT. Preliminary tally for drawer K: 27 labels missing out of 100 records sampled. Marked provisional pending the independent recount.",
          "SIGNED CORRECTION. The independent final recount for drawer K found 18 missing labels in 120 sampled records. This signed count supersedes the preliminary tally. No other drawers were sampled.",
          "DECISION RULE. Escalate a drawer for a full inspection if at least 20 percent of its sampled records have missing labels. Decide using the signed count. The review applies only to the sampled drawer.",
        ],
      },
    ]);
    const id = await startLiveNotebookTask(page, api, {
      title,
      team: true,
      prompt:
        "The preliminary tally suggested drawer K should be escalated. Delegate one notebook researcher to reconcile the preliminary tally against the signed recount, and a second to check the decision rule and the limits of the sample. Verify their findings, compute the final missing-label rate, and decide whether to escalate. Cite each source claim and calculation.",
      instructions:
        "Use the original audit pages. Place the original page citation beside each tally and the threshold. Give a direct verdict for drawer K in your report and state the scope of the sample.",
    });
    const run = await inspectLiveResult(
      page,
      api,
      id,
      title,
      path.join(directory, "research-progress.png"),
    );
    const specialists = run.agents ?? [];
    expect(new Set(specialists.map((a) => a.name)).size).toBeGreaterThanOrEqual(
      2,
    );
    expect(
      specialists.every(
        (a) => a.status === "completed" && a.citationIds.length > 0,
      ),
    ).toBe(true);
    expect(run.answer).toMatch(/\b27\b/);
    expect(run.answer).toMatch(/\b100\b/);
    expect(run.answer).toMatch(/\b18\b/);
    expect(run.answer).toMatch(/\b120\b/);
    expect(run.answer).toMatch(/15\s*(?:%|percent)/i);
    expect(run.answer).toMatch(/20\s*(?:%|percent)/i);
    expect(run.answer).toMatch(
      /(?:no|not|below|under|unnecessary|doesn.t)[^.\n]{0,45}(?:escalat|threshold|inspection)|escalation[^.\n]{0,35}(?:unnecessary|not required|not warranted)/i,
    );
    expect(citedPages(run)).toEqual([1, 2, 3]);
    const paragraphs = run.answer.split(/\n\s*\n/);
    for (const [pageNumber, figure] of [
      [1, 27],
      [2, 18],
      [3, 20],
    ]) {
      expect(
        paragraphs.some((paragraph, index) => {
          if (!new RegExp(`\\b${figure}\\b`).test(paragraph)) return false;
          const next = paragraphs[index + 1] ?? "";
          const claim = /^\s*\**Sources?\s*:/i.test(next)
            ? paragraph + "\n" + next
            : paragraph;
          return citationReferences(claim, run.citations).some(
            (id) => run.citations.find((c) => c.id === id)?.page === pageNumber,
          );
        }),
        `The claim using ${figure} cites its original page ${pageNumber}`,
      ).toBe(true);
    }
    await saveLiveNotebookReport(page, run, directory);
    writeFileSync(
      path.join(directory, "audit.json"),
      JSON.stringify(
        {
          signedRate: 18 / 120,
          threshold: 0.2,
          verdict: "below threshold",
          pages: citedPages(run),
          researchers: run.agents!.map((a) => ({
            name: a.name,
            status: a.status,
            citations: a.citationIds,
          })),
          runId: run.id,
          traceId: run.traceId,
          model: run.connection.model,
          calls: run.calls,
        },
        null,
        2,
      ),
    );
  });
});
