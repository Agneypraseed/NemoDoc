import { test, expect } from "./fixtures";
import { createApp } from "../../server/app.ts";
import type { AddressInfo } from "node:net";
import { mkdirSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { snapshot, scriptedModel } from "../fixtures/evidence-workspace.ts";
import type { WorkflowRun } from "../../src/workspace-types.ts";

test("existing evidence workflows: inspect queries, edit and approve proposals, and import into Studio", async ({
  browser,
}, testInfo) => {
  const directory = mkdtempSync(path.join(tmpdir(), "nemodoc-workflows-"));
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 1440, height: 1000 },
    recordVideo: process.env.RECORD_WORKFLOWS
      ? { dir: "output/workflow-video", size: { width: 1440, height: 1000 } }
      : undefined,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors: string[] = [];
  let completed = false;
  page.on("pageerror", (e) => errors.push(e.message));
  const app = createApp(
    {
      apiKey: "fixture-key",
      baseUrl: "https://api.tokenfactory.nebius.com/v1",
      model: "nvidia/test-nemotron",
    },
    scriptedModel(),
    {
      traceSpoolFile: path.join(directory, "traces.jsonl"),
    },
  );
  await app.locals.workspace.ready;
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (pathname: string, body: unknown) => {
    const response = await fetch(url + "/api/agent/workspace/" + pathname, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    expect(response.ok, JSON.stringify(data)).toBe(true);
    return data;
  };
  await context.route("**/api/agent**", async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    const response = await fetch(url + target.pathname + target.search, {
      method: request.method(),
      headers: { "Content-Type": "application/json" },
      body: request.postData() || undefined,
    });
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: await response.text(),
    });
  });
  try {
    // The current composer starts delegated tasks. Seed legacy workflows via
    // their API, then open and review their proposals through the dashboard.
    const notebookId = "welcome";
    await post("snapshot", { ...snapshot, notebookId });
    const runs: WorkflowRun[] = [];
    for (const task of [
      {
        workflow: "study_revision",
        prompt: "Prepare a revision plan from my notes.",
        sourceIds: ["book"],
        noteIds: ["basis"],
      },
      {
        workflow: "research_synthesis",
        prompt: "Compare the findings and limits of the two selected papers.",
        sourceIds: ["paper-a", "paper-b"],
        noteIds: ["opt-a", "opt-b"],
      },
    ]) {
      runs.push(await post("run", { ...task, notebookId }));
      await app.locals.workspace.worker.tick();
    }
    await page.goto("/app");
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page
      .getByRole("button", { name: "Inspect Study revision", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Open findings & actions", exact: true })
      .click();
    const flow = page.getByRole("region", { name: "Evidence workflows" });
    await expect(flow).toBeVisible();
    for (const run of runs) {
      const article = flow.locator(`article[data-run-id="${run.id}"]`);
      await expect(article.getByRole("heading").first()).toContainText(
        "completed",
      );
      await article.getByText(/Queries, evidence/).click();
      await expect(article).toContainText("query_notes");
      if (run.workflow === "research_synthesis") {
        await expect(
          article.getByRole("region", { name: "Research evidence report" }),
        ).toBeVisible();
        await expect(article.getByRole("table").getByRole("row")).toHaveCount(
          3,
        );
        await expect(article).toContainText("Ritchie");
        await expect(article).toContainText("Okano");
        await expect(article).toContainText("Qualifies");
      }
      await article.getByText(/\[1\] notes/).click();
      await page.screenshot({
        path: `output/${run.workflow === "study_revision" ? "study" : "research"}-evidence.png`,
      });
      const content = article.getByLabel("Content", { exact: true }).first();
      await content.fill(
        "Edited, cited guide: protect attention and keep the original passage close. [2]",
      );
      await article
        .getByRole("button", { name: "Save edits for review" })
        .click();
      await expect(article).toContainText("revision 2");
      await article
        .getByRole("button", { name: "Approve selected actions" })
        .click();
      await expect(article).toContainText("approved");
    }
    const imports = flow.getByRole("button", { name: "Import into Studio" });
    await expect(imports).toHaveCount(2);
    await imports.first().click();
    await imports.first().click();
    await imports.last().click();
    await page.getByRole("button", { name: "Studio", exact: true }).click();
    await expect(
      page.getByLabel("Saved study material").locator("option"),
    ).toHaveCount(3);
    expect(errors).toEqual([]);
    completed = true;
  } catch (error) {
    console.error("Workflow browser failure:", error);
    throw error;
  } finally {
    const video = page.video();
    await context.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
    await context.close();
    if (process.env.RECORD_WORKFLOWS && video && completed) {
      mkdirSync("docs/demo", { recursive: true });
      copyFileSync(
        await video.path(),
        path.resolve("docs/demo/evidence-workflows.webm"),
      );
    }
    app.locals.workspace.worker.stop();
    await app.locals.workspace.repository.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await app.locals.traceStore.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
