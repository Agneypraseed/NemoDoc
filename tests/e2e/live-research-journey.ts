import { expect, type Browser } from "@playwright/test";
import express from "express";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createApp } from "../../server/app.ts";
import { SettingsStore } from "../../server/settings.ts";
import { modelEnvironment } from "../../server/model-environment.ts";
import type { AgentRun } from "../../src/agent-types.ts";
import { citationReferences } from "../../src/lib/citations.ts";

export async function liveResearchJourney(
  browser: Browser,
  delegation: boolean,
) {
  mkdirSync("output", { recursive: true });
  const directory = mkdtempSync(path.resolve("output/live-research-"));
  const synthetic = process.env.NEMODOC_LIVE_SYNTHETIC === "1";
  let book = path.resolve(process.env.NEMODOC_MML_BOOK || "data/mml-book.pdf");
  if (synthetic) {
    book = path.join(directory, "synthetic-pca.pdf");
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    for (const text of [
      "PUBLIC SYNTHETIC PCA TEST. For centered data, sample covariance is S = (1/n) sum x_i x_i^T. Principal components are orthonormal eigenvectors for the largest eigenvalues. Coordinates are z = U^T x.",
      "PUBLIC SYNTHETIC PCA TEST. Orthogonal reconstruction is U U^T x. Leading covariance eigenvectors minimize squared reconstruction error. These synthetic pages contain no neural network experiment or empirical result.",
    ]) {
      pdf.addPage().drawText(text, {
        x: 45,
        y: 720,
        size: 12,
        font,
        maxWidth: 500,
        lineHeight: 19,
      });
    }
    writeFileSync(book, await pdf.save());
  }
  expect(
    existsSync(book),
    "Supply the explicitly approved local MML PDF.",
  ).toBe(true);
  const settings = new SettingsStore(
    modelEnvironment(process.env),
    "data/settings.json",
  );
  expect(
    settings.value.apiKey,
    "Configure a saved Nemotron connection or environment defaults.",
  ).toBeTruthy();
  const app = createApp(settings.value, fetch, {
    agentFile: path.join(directory, "private", "agent.json"),
    workspaceFile: path.join(directory, "private", "workspace.json"),
    traceSpoolFile: path.join(directory, "private", "traces.jsonl"),
  });
  await app.locals.workspace.ready;
  app.use(express.static(path.resolve("dist")));
  app.get("/{*splat}", (_req, res) =>
    res.sendFile(path.resolve("dist/index.html")),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    recordVideo: { dir: path.join(directory, "video") },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const taskTitle = delegation
    ? "Live PCA team research"
    : "Live PCA study explanation";
  const prompt = delegation
    ? "Delegate two complementary notebook researchers to explain PCA covariance eigenvectors and reconstruction error. Read original passages, synthesize the findings, cite every source claim and state evidence limits."
    : "Explain how covariance eigenvectors determine principal components and why they minimize reconstruction error. Read and cite the original passages. State evidence limits.";
  let completed: AgentRun | undefined;
  try {
    await page.goto(api + "/app");
    await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
    await page
      .getByRole("button", { name: "New notebook", exact: true })
      .click();
    await page.getByRole("textbox", { name: "Notebook title" }).fill(taskTitle);
    await page
      .getByRole("button", { name: "Create notebook", exact: true })
      .click();
    await page
      .getByLabel("Upload sources", { exact: true })
      .setInputFiles(book);
    await expect(page.locator('[data-page="1"] canvas')).toBeVisible({
      timeout: 120000,
    });
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page
      .getByRole("button", { name: "Expand Agent to full screen", exact: true })
      .click();
    const composer = page.getByRole("form", { name: "New agent task" });
    await composer.getByText("Sources & files", { exact: true }).click();
    await composer
      .getByText("Choose notebook sources", { exact: true })
      .click();
    await composer.getByLabel(path.basename(book), { exact: true }).check();
    await composer
      .getByLabel(
        "Store the selected extracted text on my local server and let my tasks send retrieved passages to the chosen model provider.",
      )
      .check();
    await composer
      .getByRole("button", { name: "Save source permissions", exact: true })
      .click();
    await expect(
      page.getByText("Source permissions updated.", { exact: true }),
    ).toBeVisible();
    await composer
      .getByText("Choose notebook sources", { exact: true })
      .click();
    await composer.getByText("Sources & files", { exact: true }).click();
    await composer
      .getByLabel("What should I do?", { exact: true })
      .fill(prompt);
    await composer
      .getByRole("button", {
        name: delegation ? "Automatic team" : "One agent",
        exact: true,
      })
      .click();
    await composer
      .getByLabel("Agent instructions", { exact: true })
      .fill(
        "Use the selected notebook only. Cite original pages. Finish with a clear answer grounded in evidence.",
      );
    await composer.getByText("Task settings", { exact: true }).click();
    await composer.getByLabel("Task name", { exact: true }).fill(taskTitle);
    await composer.getByText("Task settings", { exact: true }).click();
    const queued = page.waitForResponse(
      (r) =>
        r.url() === api + "/api/agent/task" && r.request().method() === "POST",
    );
    await composer
      .getByRole("button", { name: "Start research", exact: true })
      .click();
    const task = await (await queued).json();
    await expect
      .poll(
        () => {
          completed = app.locals.agent.data.state.runs.find(
            (r: AgentRun) => r.taskId === task.id,
          );
          return completed?.status;
        },
        { timeout: 600000, intervals: [1000, 2000] },
      )
      .toBe("completed");
    expect(completed!.answer).toBeTruthy();
    const cited = citationReferences(completed!.answer, completed!.citations);
    expect(cited.length).toBeGreaterThan(0);
    expect(completed!.citations.some((c) => cited.includes(c.id))).toBe(true);
    if (delegation) {
      expect(completed!.agents?.length).toBeGreaterThanOrEqual(2);
      expect(
        completed!.agents?.every((a) => a.status === "completed" && !!a.answer),
      ).toBe(true);
    }
    await page
      .getByRole("button", { name: `Inspect ${taskTitle}`, exact: true })
      .click();
    const result = page.locator(".agent-result").filter({
      has: page.getByRole("heading", { name: taskTitle, exact: true }),
    });
    await expect(result).toContainText("completed");
    await result
      .getByRole("button", { name: "Save report to Notes", exact: true })
      .click();
    await expect(
      result.getByRole("button", { name: "Saved to Notes", exact: true }),
    ).toBeDisabled();
    const download = page.waitForEvent("download");
    await result
      .getByRole("button", { name: "Download report", exact: true })
      .click();
    await (await download).saveAs(path.join(directory, "report.md"));
    await page.screenshot({
      path: path.join(directory, "completed.png"),
      fullPage: true,
    });
    await page.reload();
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page.getByRole("button", { name: "Dashboard", exact: true }).click();
    await page
      .getByRole("button", { name: `Inspect ${taskTitle}`, exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Saved to Notes", exact: true }),
    ).toBeDisabled();
    expect(errors).toEqual([]);
    writeFileSync(
      path.join(directory, "summary.json"),
      JSON.stringify(
        {
          taskId: task.id,
          runId: completed!.id,
          model: completed!.connection.model,
          delegation,
          calls: completed!.calls,
          status: completed!.status,
          citationCount: cited.length,
          agents: completed!.agents?.map((a) => ({
            name: a.name,
            status: a.status,
            calls: a.calls,
          })),
        },
        null,
        2,
      ),
    );
  } finally {
    await context.close();
    app.locals.agent.stop();
    app.locals.workspace.worker.stop();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await app.locals.workspace.repository.close();
    await app.locals.traceStore.close();
  }
}
