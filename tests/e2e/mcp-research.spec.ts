import { expect, test } from "@playwright/test";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../../server/app";
import { createMcpFixture } from "../fixtures/mcp-transport";
import type { AgentRun } from "../../src/agent-types";
import type { McpPublicConnection } from "../../src/mcp-types";

test("connect research servers, save a cited comparison and refresh its watch", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const directory = mkdtempSync(path.join(tmpdir(), "nemodoc-mcp-ui-"));
  const fixture = createMcpFixture();
  const modelId = "example/atlas-small";
  const title = "Watch Atlas model licensing";
  const inference: typeof fetch = async (url, init) => {
    if (!String(url).endsWith("/chat/completions"))
      return fixture.fetcher(url, init);
    const body = JSON.parse(String(init?.body));
    const names: string[] = body.tools.map(
      (t: { function: { name: string } }) => t.function.name,
    );
    const results = body.messages.filter(
      (m: { role: string }) => m.role === "tool",
    );
    const call = (suffix: string, args: unknown) => {
      const name = names.find((n) => n.endsWith(suffix));
      if (!name) throw new Error("Missing granted tool " + suffix);
      return {
        content: null,
        tool_calls: [
          {
            id: "call-" + results.length,
            type: "function",
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      };
    };
    let message;
    if (!results.length)
      message = call("_search_models", {
        query: "multilingual retrieval",
        limit: 3,
      });
    else if (results.length === 1)
      message = call("_read_model_card", { modelId });
    else if (results.length === 2)
      message = call("_read_record", { id: "atlas" });
    else {
      const card = JSON.parse(results[1].content).items.find(
        (item: { evidence?: boolean; entityId?: string }) =>
          item.evidence && item.entityId,
      );
      const excerpt: string = card.text
        .split("\n")
        .find((line: string) => line.toLowerCase().includes(fixture.license))!;
      message = call("save_shortlist", {
        candidates: [
          {
            name: modelId,
            identityCitationId: card.id,
            fields: [
              {
                key: "license",
                observations: [
                  { value: fixture.license, citationId: card.id, excerpt },
                ],
              },
            ],
          },
        ],
      });
    }
    return Response.json({ choices: [{ message }] });
  };
  const app = createApp(
    {
      apiKey: "synthetic",
      baseUrl: "https://api.tokenfactory.nebius.com/v1",
      model: "nvidia/test-nemotron",
    },
    inference,
    {
      agentFile: path.join(directory, "agent.json"),
      workspaceFile: path.join(directory, "workspace.json"),
      traceSpoolFile: path.join(directory, "trace.jsonl"),
      startWorkspaceWorker: false,
    },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const api = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const request = route.request();
    const response = await fetch(api + url.pathname + url.search, {
      method: request.method(),
      headers: { "Content-Type": "application/json" },
      body: request.postData() ?? undefined,
    });
    await route.fulfill({
      status: response.status,
      contentType: response.headers.get("content-type") ?? "application/json",
      body: await response.text(),
    });
  });
  try {
    await page.goto("/app");
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page
      .getByRole("button", { name: "Connections", exact: true })
      .click();
    const builtins = (
      await (await page.request.get(api + "/api/mcp/connections")).json()
    ).connections as McpPublicConnection[];
    const hub = page.getByRole("region", {
      name: builtins.find((s) => s.id === "huggingface")!.name,
      exact: true,
    });
    const settings = page.getByRole("dialog", { name: "Settings" });
    const openMcpSettings = async () => {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await settings
        .getByRole("button", { name: "MCP servers", exact: true })
        .click();
    };
    await openMcpSettings();
    await expect(settings.getByText("0 of 2 connected")).toBeVisible();
    await expect(
      settings.locator("summary").filter({ hasText: "arXiv" }),
    ).toContainText("Setup required");
    const hubRow = settings
      .locator("summary")
      .filter({ hasText: "Hugging Face" });
    await hubRow.click();
    await settings
      .getByRole("region", { name: "Hugging Face", exact: true })
      .getByRole("button", { name: "Test connection" })
      .click();
    await expect(settings.getByText("1 of 2 connected")).toBeVisible();
    await expect(hubRow).toContainText("search_models");
    await expect(hubRow).toContainText("read_model_card");
    await settings.getByRole("button", { name: "Close dialog" }).click();
    await expect(hub.getByText("Connected", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Add HTTPS server" }).click();
    const customForm = page.getByRole("form", { name: "MCP server settings" });
    await customForm.getByLabel("Server name").fill("Atlas catalog");
    await customForm
      .getByLabel("HTTPS endpoint")
      .fill("https://mcp.example.org/");
    await customForm.getByRole("button", { name: "Save server" }).click();
    const custom = page.getByRole("region", {
      name: "Atlas catalog",
      exact: true,
    });
    await custom.getByRole("button", { name: "Test connection" }).click();
    await custom.getByRole("checkbox", { name: /read_record/ }).check();
    await custom.getByRole("button", { name: "Save tool permissions" }).click();
    await expect(
      custom.getByRole("button", { name: "Save tool permissions" }),
    ).toBeDisabled();
    await openMcpSettings();
    await expect(settings.getByText("2 of 3 connected")).toBeVisible();
    await expect(
      settings.locator("summary").filter({ hasText: "Atlas catalog" }),
    ).toContainText("read_record");
    await settings.getByRole("button", { name: "Close dialog" }).click();
    await page.getByRole("button", { name: "Research", exact: true }).click();
    const form = page.getByRole("form", { name: "New agent task" });
    await form.getByRole("button", { name: "One agent", exact: true }).click();
    await form.getByText("MCP research sources", { exact: true }).click();
    for (const tool of ["search_models", "read_model_card", "read_record"])
      await form.getByLabel(tool, { exact: true }).check();
    await form.getByLabel("Save a verified comparison").check();
    await form
      .getByLabel("What should I do?")
      .fill(
        "Compare the Atlas multilingual model license and monitor the original model card.",
      );
    await form.getByText("Schedule & delivery", { exact: true }).click();
    await form.getByLabel("Repeat", { exact: true }).selectOption("24");
    await form.getByText("Task settings", { exact: true }).click();
    await form.getByLabel("Task name", { exact: true }).fill(title);
    await form.getByRole("button", { name: "Schedule task" }).click();
    const runs = () =>
      (app.locals.agent.data.state.runs as AgentRun[]).filter(
        (r) => r.title === title,
      );
    await expect
      .poll(
        () =>
          runs().find((r) => r.status === "completed")?.shortlist?.candidates
            .length,
      )
      .toBe(1);
    const first = runs()[0];
    expect(
      first.sourceActivity?.find((s) => s.serverId === "huggingface")
        ?.candidates,
    ).toBeGreaterThan(0);
    expect(first.toolAccess?.web).toBe(false);
    expect(
      first.sourceActivity?.find((s) => s.serverName === "Atlas catalog")
        ?.calls,
    ).toBe(1);
    await page
      .getByRole("button", { name: "Inspect " + title, exact: true })
      .click();
    const comparison = page.getByRole("region", {
      name: "Verified comparison",
      exact: true,
    });
    const license = comparison.getByText(/^mit \[/i);
    await license.click();
    await expect(comparison.locator("td blockquote").first()).toContainText(
      /mit/i,
    );
    const reader = page.getByRole("region", { name: "Research report reader" });
    await reader.getByRole("button", { name: "Markdown", exact: true }).click();
    const rawReport = await reader
      .getByLabel("Report Markdown source")
      .textContent();
    expect(rawReport).toContain("### Cited evidence");
    expect(rawReport).toContain("Atlas Small");
    const reportDownload = page.waitForEvent("download");
    await reader.getByRole("button", { name: "Download report" }).click();
    const reportPath = path.join(directory, "downloaded-report.md");
    await (await reportDownload).saveAs(reportPath);
    expect(readFileSync(reportPath, "utf8")).toBe(rawReport);
    const localText =
      "# Reviewed comparison\n\nA locally reviewed source passage [4].\n\n### [4] Reviewed source\n\nThe recorded passage.";
    await reader.getByLabel("Choose a Markdown file").setInputFiles({
      name: "review.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(localText),
    });
    await expect(
      reader.getByRole("heading", { name: "Reviewed comparison" }),
    ).toBeVisible();
    await reader.getByRole("button", { name: "Read source 4" }).click();
    await expect(
      reader.getByRole("heading", { name: "[4] Reviewed source", exact: true }),
    ).toBeFocused();
    await reader.getByRole("button", { name: "Markdown", exact: true }).click();
    await expect(reader.getByLabel("Report Markdown source")).toHaveText(
      localText,
    );
    await reader
      .getByRole("button", { name: "Return to agent report" })
      .click();
    await reader.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(comparison).toBeVisible();
    await page.getByRole("button", { name: "Save report to Notes" }).click();
    await expect(
      page.getByRole("button", { name: "Saved to Notes" }),
    ).toBeDisabled();
    await page.reload();
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page
      .getByRole("button", { name: "Inspect " + title, exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Saved to Notes" }),
    ).toBeDisabled();
    await expect(comparison).toContainText("mit");
    await page.locator(".agent-more-nav > summary").click();
    await page
      .getByRole("button", { name: "Tasks & schedules", exact: true })
      .click();
    fixture.license = "apache-2.0";
    await page
      .locator("article.agent-task")
      .filter({ hasText: title })
      .getByRole("button", { name: "Run now" })
      .click();
    await expect
      .poll(
        () =>
          runs().find((r) => r.id !== first.id && r.status === "completed")
            ?.shortlist?.changes?.changed.length,
      )
      .toBe(1);
    const second = runs().find((r) => r.id !== first.id)!;
    expect(second.shortlist?.changes?.previousRunId).toBe(first.id);
    expect(
      second.shortlist!.changes!.previousCandidates[0].fields[0].observations[0]
        .value,
    ).toBe("mit");
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page
      .getByRole("button", { name: "Inspect " + title, exact: true })
      .first()
      .click();
    await expect(comparison).toContainText("apache-2.0");
    await comparison
      .getByText("Previous observations", { exact: true })
      .click();
    await expect(comparison.locator("table").last()).toContainText("mit");
    await test.info().attach("Monitored license change", {
      body: JSON.stringify(
        { baseline: first.shortlist, refresh: second.shortlist },
        null,
        2,
      ),
      contentType: "application/json",
    });
    await test.info().attach("Reopened comparison", {
      body: await comparison.screenshot(),
      contentType: "image/png",
    });
  } finally {
    app.locals.agent.stop();
    app.locals.workspace.worker.stop();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await app.locals.workspace.repository.close();
    await app.locals.traceStore.close();
    if (
      path.dirname(directory) === path.resolve(tmpdir()) &&
      path.basename(directory).startsWith("nemodoc-mcp-ui-")
    )
      rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
  }
});
