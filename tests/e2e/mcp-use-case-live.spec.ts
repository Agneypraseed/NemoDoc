import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { inspectLiveResult, withLiveResearchApp } from "./live-use-case-app";
import type { McpPublicConnection } from "../../src/mcp-types";
import type { McpResearchRegistry } from "../../server/mcp/registry";
import type { AgentRun } from "../../src/agent-types";

const title = "English and German lecture-note retrieval";

test("connect a public documentation catalog through custom HTTPS settings", async ({
  browser,
}) => {
  test.skip(
    process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1",
    "Calls the public Microsoft Learn MCP server.",
  );
  await withLiveResearchApp(browser, async ({ page, api, app, directory }) => {
    await page.goto(api + "/app");
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page
      .getByRole("button", { name: "Connections", exact: true })
      .click();
    await page.getByRole("button", { name: "Add HTTPS server" }).click();
    const settings = page.getByRole("form", { name: "MCP server settings" });
    await settings.getByLabel("Server name").fill("Microsoft Learn");
    await settings
      .getByLabel("HTTPS endpoint")
      .fill("https://learn.microsoft.com/api/mcp");
    await settings.getByRole("button", { name: "Save server" }).click();
    const catalog = page.getByRole("region", {
      name: "Microsoft Learn",
      exact: true,
    });
    await catalog.getByRole("button", { name: "Test connection" }).click();
    const tool = "microsoft_docs_search";
    await catalog.getByRole("checkbox", { name: /^microsoft_docs_search\b/ }).check();
    await catalog
      .getByRole("button", { name: "Save tool permissions" })
      .click();
    await expect(
      catalog.getByRole("button", { name: "Save tool permissions" }),
    ).toBeDisabled();
    const connections = (
      await (await page.request.get(api + "/api/mcp/connections")).json()
    ).connections as McpPublicConnection[];
    const saved = connections.find((c) => c.name === "Microsoft Learn")!;
    expect(saved.permittedTools).toEqual([tool]);
    const grants = [
      { serverId: saved.id, revision: saved.revision, toolNames: [tool] },
    ];
    const registry: McpResearchRegistry = app.locals.mcp;
    const result = await registry.call(
      grants,
      saved.id,
      tool,
      { query: "Microsoft Learn MCP server" },
      AbortSignal.timeout(45_000),
    );
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((item) => item.level === "lead")).toBe(true);
    await expect(
      registry.call(
        grants,
        saved.id,
        "microsoft_docs_fetch",
        { url: "https://learn.microsoft.com/" },
        AbortSignal.timeout(1000),
      ),
    ).rejects.toThrow(/scope/);
    await catalog.screenshot({
      path: path.join(directory, "custom-mcp-connection.png"),
    });
  });
});

test("verify three multilingual retrieval models against Hub cards, arXiv and public benchmark sources", async ({
  browser,
}) => {
  test.skip(
    process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1",
    "Uses actual public research and inference providers.",
  );
  await withLiveResearchApp(
    browser,
    async ({ api, page, directory, app }) => {
      await page.goto(api + "/app");
      await page.getByRole("button", { name: "Agent", exact: true }).click();
      await page
        .getByRole("button", { name: "Expand Agent to full screen" })
        .click();
      await page
        .getByRole("button", { name: "Connections", exact: true })
        .click();
      const servers = (
        await (await page.request.get(api + "/api/mcp/connections")).json()
      ).connections as McpPublicConnection[];
      for (const id of ["huggingface", "arxiv"]) {
        const server = servers.find((s) => s.id === id)!;
        const section = page.getByRole("region", {
          name: server.name,
          exact: true,
        });
        const tested = page.waitForResponse((r) =>
          r.url().endsWith("/" + id + "/test"),
        );
        await section.getByRole("button", { name: "Test connection" }).click();
        const response = await tested;
        expect(
          response.ok(),
          response.ok() ? undefined : (await response.json()).error,
        ).toBe(true);
      }
      await page.getByRole("button", { name: "Research", exact: true }).click();
      const form = page.getByRole("form", { name: "New agent task" });
      await form
        .getByRole("button", { name: "One agent", exact: true })
        .click();
      await form.getByText("MCP research sources", { exact: true }).click();
      for (const tool of [
        "search_models",
        "read_model_card",
        "search_papers",
        "read_paper",
      ])
        await form.getByLabel(tool, { exact: true }).check();
      await form.getByLabel("Save a verified comparison").check();
      await form.getByLabel("Allow public web search and page reading").check();
      await form
        .getByLabel("What should I do?")
        .fill(
          "Find three models for searching English and German lecture notes. Discover multilingual embedding models on Hugging Face and open their original model cards at a pinned revision. Compare license, model size, and published multilingual retrieval results. Check a paper linked by a model card via arXiv. Use public web search to read the original MTEB benchmark paper (arXiv 2210.07316) or the benchmark maintainers' official MTEB repository to verify the evaluation protocol. Match scores only for the same benchmark, language, split and metric. Mark missing details and save the three-model verified shortlist.",
        );
      await form.getByText("Task settings", { exact: true }).click();
      await form.getByLabel("Task name", { exact: true }).fill(title);
      await form.getByText("Schedule & delivery", { exact: true }).click();
      await form.getByLabel("Repeat", { exact: true }).selectOption("24");
      const submitted = page.waitForResponse(
        (r) =>
          r.url() === api + "/api/agent/task" &&
          r.request().method() === "POST",
      );
      await form
        .getByRole("button", { name: "Schedule task", exact: true })
        .click();
      const response = await submitted;
      expect(response.ok()).toBe(true);
      const task = await response.json();
      const run = await inspectLiveResult(page, api, task.id, title, {
        path: path.join(directory, "discovery-in-progress.png"),
        actionSuffix: "_search_models",
      });
      const result = page.getByRole("region", {
        name: "Verified comparison",
        exact: true,
      });
      await expect(result).toBeVisible();
      const rows = run.shortlist!.candidates;
      expect(rows).toHaveLength(3);
      expect(
        rows.every(
          (r) =>
            !!r.identity.revision && r.identity.evidenceLevel === "full-text",
        ),
      ).toBe(true);
      expect(
        rows.every((r) => r.fields.some((f) => /licen[cs]e/i.test(f.key))),
      ).toBe(true);
      const evidence = rows.flatMap((r) =>
        r.fields.flatMap((f) => f.observations),
      );
      expect(evidence.some((o) => /arxiv\.org\/abs\//i.test(o.sourceUri))).toBe(
        true,
      );
      expect(
        run.citations.some(
          (c) =>
            c.kind === "web" &&
            c.url &&
            (/arxiv\.org\/(?:html|pdf|abs)\/2210\.07316|github\.com\/embeddings-benchmark\/mteb(?:\/|$)/i.test(
              c.url,
            ) ||
              (new URL(c.url).hostname === "aclanthology.org" &&
                /massive text embedding benchmark/i.test(c.text))),
        ),
        "A retrieved original benchmark publication or maintainer record is required",
      ).toBe(true);
      await result
        .locator("tbody tr")
        .first()
        .locator("summary")
        .first()
        .click();
      await expect(result.locator("blockquote").first()).toBeVisible();
      await result.screenshot({ path: path.join(directory, "comparison.png") });
      await page
        .getByRole("region", { name: "Agent work timeline" })
        .screenshot({ path: path.join(directory, "research-progress.png") });
      await page.getByRole("button", { name: "Save report to Notes" }).click();
      await expect(
        page.getByRole("button", { name: "Saved to Notes" }),
      ).toBeDisabled();
      writeFileSync(
        path.join(directory, "mcp-public-evidence.json"),
        JSON.stringify(
          {
            taskId: task.id,
            runId: run.id,
            model: run.connection.model,
            sources: run.sourceActivity,
            comparison: run.shortlist,
          },
          null,
          2,
        ),
      );
      await page.locator(".agent-more-nav > summary").click();
      await page
        .getByRole("button", { name: "Tasks & schedules", exact: true })
        .click();
      const watch = page.locator("article.agent-task").filter({
        has: page.getByRole("heading", { name: title, exact: true }),
      });
      await watch.getByRole("button", { name: "Run now" }).click();
      let refreshed: AgentRun | undefined;
      await expect
        .poll(
          () => {
            refreshed = (app.locals.agent.data.state.runs as AgentRun[]).find(
              (r) => r.taskId === task.id && r.id !== run.id,
            );
            return refreshed && refreshed.status !== "running";
          },
          { timeout: 360000, intervals: [1000, 3000] },
        )
        .toBe(true);
      expect(refreshed!.status, refreshed!.error).toBe("completed");
      expect(refreshed!.shortlist?.changes?.previousRunId).toBe(run.id);
      expect(
        refreshed!.steps.some(
          (step) =>
            step.serverId === "huggingface" &&
            step.toolName === "search_models" &&
            step.status === "succeeded",
        ),
        "The watch must run fresh Hub discovery alongside refreshing its saved models",
      ).toBe(true);
      expect(
        refreshed!
          .shortlist!.changes!.previousCandidates.map((c) => c.id)
          .sort(),
      ).toEqual(rows.map((c) => c.id).sort());
      await watch.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(watch).toContainText("cancelled");
      writeFileSync(
        path.join(directory, "mcp-monitor.json"),
        JSON.stringify(
          {
            runId: refreshed!.id,
            sourceActivity: refreshed!.sourceActivity,
            shortlist: refreshed!.shortlist,
          },
          null,
          2,
        ),
      );
    },
    {
      webConnectionFile:
        process.env.NEMODOC_LIVE_WEB_CONNECTION_FILE ||
        "data/workspace.json.web-connection.json",
    },
  );
});
