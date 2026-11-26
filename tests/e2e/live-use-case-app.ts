import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import express from "express";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { createApp } from "../../server/app.ts";
import { modelEnvironment } from "../../server/model-environment.ts";
import { WebResearch } from "../../server/workspace/web-research.ts";
import type { AgentRun, AgentState } from "../../src/agent-types.ts";
import type { TraceEventPage } from "../../src/trace-types.ts";

export async function withLiveResearchApp(
  browser: Browser,
  work: (environment: {
    app: ReturnType<typeof createApp>;
    api: string;
    context: BrowserContext;
    page: Page;
    directory: string;
  }) => Promise<void>,
  options: { webConnectionFile?: string } = {},
) {
  if (process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1")
    throw new Error(
      "Set NEMODOC_RESEARCH_USE_CASES_LIVE=1 to authorize live use-case checks.",
    );
  const env = {
    ...(existsSync(".env") ? parse(readFileSync(".env")) : {}),
    ...process.env,
  };
  if (!env.NEBIUS_API_KEY) throw new Error("A Nebius API key is required.");
  const config = modelEnvironment(env);
  if (
    config.baseUrl !== "https://api.tokenfactory.nebius.com/v1" ||
    !/^nvidia\/[^/]*nemotron/i.test(config.model)
  )
    throw new Error(
      "Use the Nebius Token Factory endpoint and an NVIDIA Nemotron model for these checks.",
    );
  mkdirSync("output", { recursive: true });
  const directory = mkdtempSync(path.resolve("output/research-use-case-"));
  const app = createApp(config, fetch, {
    agentFile: path.join(directory, "agent.json"),
    traceSpoolFile: path.join(directory, "trace.jsonl"),
  });
  await app.locals.workspace.ready;
  app.use(express.static(path.resolve("dist")));
  app.get("/{*splat}", (_req, res) =>
    res.sendFile(path.resolve("dist/index.html")),
  );
  const server = app.listen(0, "127.0.0.1");
  let context: BrowserContext | undefined;
  try {
    await new Promise<void>((resolve, reject) =>
      server.once("listening", resolve).once("error", reject),
    );
    const api = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    if (options.webConnectionFile) {
      // Import only the active public-search credential. Configure the disposable
      // instance before a browser attaches; credentials never enter browser traces.
      const saved = new WebResearch(options.webConnectionFile);
      if (!saved.value.tested || !saved.value.apiKey)
        throw new Error("Configure and test a public web research connection.");
      const web = app.locals.agent.web as WebResearch;
      web.save({ provider: saved.value.provider, apiKey: saved.value.apiKey });
      await web.test();
    }
    context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true,
    });
    context.setDefaultTimeout(30_000);
    context.setDefaultNavigationTimeout(45_000);
    const page = await context.newPage();
    console.log(
      "Research evidence directory:",
      path.relative(process.cwd(), directory),
    );
    try {
      await work({ app, api, context, page, directory });
    } catch (error) {
      const visiblePage = context.pages().at(-1);
      if (visiblePage)
        await visiblePage
          .screenshot({
            path: path.join(directory, "failure.png"),
            timeout: 5000,
          })
          .catch(() => {});
      throw error;
    }
  } finally {
    await context?.close();
    app.locals.agent.stop();
    app.locals.workspace.worker.stop();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await app.locals.workspace.repository.close();
    await app.locals.traceStore.close();
  }
}

export async function inspectLiveResult(
  page: Page,
  api: string,
  taskId: string,
  title: string,
  progressScreenshot?: string | { path: string; actionSuffix: string },
) {
  const dashboard = page.getByRole("region", { name: "Agent dashboard" });
  await expect(dashboard).toBeVisible();
  const inspect = dashboard.getByRole("button", {
    name: "Inspect " + title,
    exact: true,
  });
  if (!(await inspect.isVisible())) {
    await expect
      .poll(async () => {
        const state: AgentState = await (
          await page.request.get(api + "/api/agent")
        ).json();
        return state.runs.some((run) => run.taskId === taskId && run.traceId);
      })
      .toBe(true);
    await dashboard
      .getByRole("button", { name: "Refresh", exact: true })
      .click();
  }
  await inspect.click({ timeout: 45_000 });
  const inspection = dashboard.getByRole("region", {
    name: "Selected activity",
  });
  const timeline = inspection.getByRole("region", {
    name: "Agent work timeline",
  });
  await expect(
    timeline.getByRole("heading", { name: "Activity" }),
  ).toBeVisible();
  if (progressScreenshot) {
    await expect(timeline.locator(".agent-feed-live")).toBeVisible();
    if (typeof progressScreenshot === "string") {
      await expect(timeline.locator(".agent-feed-agent").nth(1)).toBeVisible();
      await timeline.screenshot({ path: progressScreenshot });
    } else {
      await expect(
        timeline
          .locator(`[data-action$="${progressScreenshot.actionSuffix}"]`)
          .first(),
      ).toBeVisible();
      await timeline.screenshot({ path: progressScreenshot.path });
    }
  }
  let run: AgentRun | undefined;
  let lastProgress = "";
  await expect
    .poll(
      async () => {
        const state: AgentState = await (
          await page.request.get(api + "/api/agent")
        ).json();
        run = state.runs.find((entry) => entry.taskId === taskId);
        const progress = [
          run?.status,
          run?.stage,
          run?.calls,
          run?.steps.at(-1)?.tool,
        ].join(" ");
        if (lastProgress !== progress) {
          console.log(title, progress);
          lastProgress = progress;
        }
        return !!run && run.status !== "running";
      },
      { timeout: 420_000, intervals: [1000, 2000] },
    )
    .toBe(true);
  expect(run!.status, run!.error).toBe("completed");
  expect(run!.answer.trim()).toBeTruthy();
  expect(run!.connection.baseUrl).toBe(
    "https://api.tokenfactory.nebius.com/v1",
  );
  const trace =
    api +
    "/api/agent/workspace/" +
    run!.notebookId +
    "/traces/" +
    run!.traceId +
    "/events";
  let after = 0;
  let responses = 0;
  for (;;) {
    const response = await page.request.get(trace, {
      params: { limit: 200, after },
    });
    expect(response.ok()).toBe(true);
    const { events, hasMore, nextCursor }: TraceEventPage =
      await response.json();
    responses += events.filter(
      (e) =>
        e.type === "model.response" &&
        e.payload.httpStatus === 200 &&
        e.payload.returnedModel === run!.connection.model &&
        !!e.payload.responseId,
    ).length;
    if (!hasMore) break;
    expect(nextCursor).toBeGreaterThan(after);
    after = nextCursor;
  }
  expect(responses).toBeGreaterThan(0);
  expect(responses).toBe(run!.calls);
  const result = dashboard.locator(".agent-result");
  await expect(
    result.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(result.locator(".agent-status")).toHaveText("completed");
  return run!;
}
