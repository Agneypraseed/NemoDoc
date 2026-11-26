import { expect, test, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { AgentRun, AgentTask } from "../../src/agent-types.ts";
import type { TraceEventPage } from "../../src/trace-types.ts";
import { citationIssues, citationReferences } from "../../src/lib/citations.ts";
import { withLiveResearchApp } from "./live-use-case-app.ts";

const title = "Harbor ferry interval monitor";
const archiveName = "harbor-baseline-A.txt";
const baseline =
  "Synthetic harbor bulletin, observation A. The boarding interval is 18 minutes. Four ferries are in service. This is the first recorded observation.";
const revision =
  "Synthetic harbor bulletin, observation B. The boarding interval is 12 minutes. Four ferries are in service.";

async function publishBulletin(page: Page, bulletin: string) {
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await page
    .getByRole("group", { name: "Notes sections" })
    .getByRole("button", { name: "Notebook", exact: true })
    .click();
  await page.getByRole("textbox", { name: "Notebook notes" }).fill(bulletin);
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  await page.locator(".agent-more-nav > summary").click();
  await page.getByRole("button", { name: "Sources", exact: true }).click();
  await page
    .getByRole("checkbox", {
      name: "Notebook notes, saved answers and annotations",
      exact: true,
    })
    .check();
  await page
    .getByRole("checkbox", { name: /Store the selected extracted text/ })
    .check();
  await page
    .getByRole("button", { name: "Save source permissions", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Source permissions updated." }),
  ).toBeVisible();
}

async function openSchedules(page: Page) {
  await page.locator(".agent-more-nav > summary").click();
  await page
    .getByRole("button", { name: "Tasks & schedules", exact: true })
    .click();
  return page
    .locator("article.agent-task")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
}

function checkEvidence(
  run: AgentRun,
  baselineFileId: string,
  hasRevision = false,
) {
  expect(run.status, run.error).toBe("completed");
  expect(run.calls).toBeGreaterThan(0);
  expect(
    run.steps.some(
      (step) => step.tool === "read_file" && step.status === "succeeded",
    ),
  ).toBe(true);
  expect(citationIssues(run.answer, run.citations)).toEqual([]);
  const cited = new Set(citationReferences(run.answer, run.citations));
  expect(
    run.citations.some(
      (citation) =>
        cited.has(citation.id) &&
        citation.sourceId === `file:${baselineFileId}` &&
        citation.text === baseline,
    ),
  ).toBe(true);
  if (hasRevision) {
    expect(
      run.citations.some(
        (citation) =>
          cited.has(citation.id) &&
          citation.sourceId === `notes:${run.notebookId}` &&
          citation.text.includes(revision) &&
          !citation.text.includes("18 minutes"),
      ),
    ).toBe(true);
  }
  expect(run.deliveries || []).toEqual([]);
}

test("live daily monitor runs with the tab closed and detects a revised bulletin", async ({
  browser,
}) => {
  test.skip(
    process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1",
    "Opt in to real Nebius inference on synthetic bulletins.",
  );
  test.setTimeout(660_000);
  await withLiveResearchApp(
    browser,
    async ({ app, api, context, page, directory }) => {
      await page.goto(api + "/app");
      await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
      await page
        .getByRole("button", { name: "New notebook", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Notebook title" })
        .fill("Harbor service watch");
      await page
        .getByRole("button", { name: "Create notebook", exact: true })
        .click();
      await publishBulletin(
        page,
        "Synthetic harbor bulletin desk. No new observation since the archived baseline.",
      );
      await page.getByRole("button", { name: "Research", exact: true }).click();
      const composer = page.getByRole("form", { name: "New agent task" });
      await composer.getByText("Sources & files", { exact: true }).click();
      await composer.getByLabel("Add a text file").setInputFiles({
        name: archiveName,
        mimeType: "text/plain",
        buffer: Buffer.from(baseline),
      });
      await expect(
        composer.getByLabel(archiveName, { exact: false }),
      ).toBeChecked();
      await composer.getByText("Sources & files", { exact: true }).click();
      await composer
        .getByLabel("What should I do?")
        .fill(
          "Monitor harbor ferry service. Compare the archived baseline bulletin with the latest notebook bulletin. If there is a newer observation, give the old and new boarding intervals, calculate the change in minutes with its direction, and say whether the number of ferries changed. Cite both original observations. If no newer observation has arrived yet, report the baseline.",
        );
      await composer
        .getByRole("button", { name: "One agent", exact: true })
        .click();
      await composer
        .getByLabel("Agent instructions", { exact: true })
        .fill(
          "Read the selected baseline file and the latest notebook note. Use the original records and put their numeric citations beside the corresponding measurements.",
        );
      await composer.getByText("Task settings", { exact: true }).click();
      await composer.getByLabel("Task name", { exact: true }).fill(title);
      await composer.getByText("Schedule & delivery", { exact: true }).click();
      await composer.getByLabel("Repeat", { exact: true }).selectOption("24");
      // datetime-local has minute precision and uses the browser's time zone.
      const scheduled = await page.evaluate(() => {
        const due = new Date(
          Math.ceil((Date.now() + 25_000) / 60_000) * 60_000,
        );
        return new Date(due.getTime() - due.getTimezoneOffset() * 60_000)
          .toISOString()
          .slice(0, 16);
      });
      await composer
        .getByLabel("Start time (leave blank to run now)")
        .fill(scheduled);
      const response = page.waitForResponse(
        (r) =>
          r.url() === api + "/api/agent/task" &&
          r.request().method() === "POST",
      );
      await composer.getByRole("button", { name: "Schedule task" }).click();
      const creation = await response;
      expect(creation.ok()).toBe(true);
      const task: AgentTask = await creation.json();
      expect(task.fileIds).toHaveLength(1);
      const baselineFileId = task.fileIds![0];
      const runs = (): AgentRun[] =>
        app.locals.agent.data.state.runs.filter(
          (run: AgentRun) => run.taskId === task.id,
        );
      const nextDue = () =>
        (app.locals.agent.data.state.tasks as AgentTask[]).find(
          (t) => t.id === task.id,
        )!.dueAt;
      const currentUrl = page.url();
      const closedSchedule = await openSchedules(page);
      await expect(closedSchedule).toContainText("Every 24 hours");
      await page.close();
      const tabClosedAt = Date.now();
      expect(tabClosedAt).toBeLessThan(task.dueAt);
      expect(context.pages()).toHaveLength(0);
      await expect
        .poll(() => runs()[0]?.status, { timeout: 280_000 })
        .toMatch(/completed|failed|interrupted|cancelled/);
      const first = runs()[0];
      checkEvidence(first, baselineFileId);
      expect(first.startedAt).toBeGreaterThanOrEqual(task.dueAt);
      expect(nextDue()).toBe(first.startedAt + 24 * 60 * 60_000);
      expect(first.answer).toMatch(/\b18\b|eighteen/i);
      expect(first.answer).toMatch(/\b4\b|\bfour\b/i);
      expect(first.answer).toMatch(
        /baseline|first|initial|no (previous|prior)/i,
      );
      expect(context.pages()).toHaveLength(0);

      const reopened = await context.newPage();
      await reopened.goto(currentUrl);
      await reopened
        .getByRole("button", { name: "Agent", exact: true })
        .click();
      await reopened
        .getByRole("button", { name: "Dashboard", exact: true })
        .click();
      await reopened
        .getByRole("button", { name: `Inspect ${title}`, exact: true })
        .click();
      const result = reopened.locator("article.agent-result");
      await expect(result.locator(".markdown")).toContainText(/18|eighteen/i);
      await publishBulletin(reopened, revision);
      const schedule = await openSchedules(reopened);
      await expect(schedule).toContainText("Every 24 hours");
      await schedule.getByRole("button", { name: "Run now" }).click();
      await expect(
        reopened
          .getByRole("status")
          .filter({ hasText: "Queued for another run." }),
      ).toBeVisible();
      await reopened
        .getByRole("button", { name: "Dashboard", exact: true })
        .click();
      await expect.poll(() => runs().length, { timeout: 30_000 }).toBe(2);
      await expect
        .poll(() => runs()[0].status, { timeout: 210_000 })
        .toMatch(/completed|failed|interrupted|cancelled/);
      const second = runs()[0];
      checkEvidence(second, baselineFileId, true);
      expect(second.answer).toMatch(/\b12\b|twelve/i);
      expect(second.answer).toMatch(/\b18\b|eighteen/i);
      expect(second.answer).toMatch(/\b6\b|\bsix\b/i);
      expect(second.answer).toMatch(
        /reduc|shorter|improv|decreas|less|fell|down|faster|drop/i,
      );
      expect(second.answer).toMatch(/\b4\b|\bfour\b/i);
      const inspections = reopened.getByRole("button", {
        name: `Inspect ${title}`,
        exact: true,
      });
      await expect(inspections).toHaveCount(2, { timeout: 25_000 });
      await inspections.first().click();
      await expect(result.locator(".markdown")).toContainText(/12|twelve/i);
      const reference = result
        .locator("details")
        .filter({
          has: reopened
            .locator("summary")
            .filter({ hasText: /Notebook notes · section/ }),
        })
        .first();
      await reference.locator("summary").click();
      await expect(reference.locator("pre")).toContainText(revision);
      const archiveReference = result.locator("details").filter({
        has: reopened.locator("summary").filter({ hasText: archiveName }),
      });
      await archiveReference.locator("summary").click();
      await expect(archiveReference.locator("pre")).toHaveText(baseline);
      await expect(
        reopened.getByRole("region", { name: "Agent work timeline" }),
      ).toContainText(/search|read/i);
      await reopened.screenshot({
        path: path.join(directory, "monitoring-result.png"),
        fullPage: true,
      });
      const activeSchedule = await openSchedules(reopened);
      await activeSchedule
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(activeSchedule).toContainText("cancelled");
      const observations = [];
      for (const run of [first, second]) {
        const trace = await reopened.request.get(
          `${api}/api/agent/workspace/${run.notebookId}/traces/${run.traceId}/events?limit=200`,
        );
        expect(trace.ok()).toBe(true);
        const { events }: TraceEventPage = await trace.json();
        const responses = events.filter(
          (event) =>
            event.type === "model.response" &&
            event.payload.httpStatus === 200 &&
            event.payload.returnedModel === run.connection.model &&
            !!event.payload.responseId,
        );
        expect(responses.length).toBe(run.calls);
        observations.push({
          id: run.id,
          traceId: run.traceId,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          answer: run.answer,
          model: run.connection.model,
          calls: run.calls,
          successfulProviderResponses: responses.length,
          tools: run.steps.map((s) => s.tool),
          citedIds: citationReferences(run.answer, run.citations),
          citedSources: run.citations
            .filter((c) =>
              citationReferences(run.answer, run.citations).includes(c.id),
            )
            .map((c) => ({ id: c.id, source: c.sourceName, text: c.text })),
        });
      }
      writeFileSync(
        path.join(directory, "monitoring.json"),
        JSON.stringify(
          {
            taskId: task.id,
            scheduledAt: task.dueAt,
            tabClosedAt,
            nextScheduledAt: nextDue(),
            cancelled: true,
            observations,
          },
          null,
          2,
        ),
      );
    },
  );
});
