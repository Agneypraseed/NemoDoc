import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { AgentRun } from "../../src/agent-types.ts";
import { citationReferences } from "../../src/lib/citations.ts";

export async function prepareLiveNotebook(
  page: Page,
  api: string,
  notebookTitle: string,
  sources: { name: string; pages: string[] }[],
) {
  const files = await Promise.all(
    sources.map(async ({ name, pages }) => {
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      for (const text of pages) {
        pdf.addPage().drawText(text, {
          font,
          size: 12,
          x: 45,
          y: 720,
          maxWidth: 500,
          lineHeight: 18,
        });
      }
      return {
        name,
        mimeType: "application/pdf",
        buffer: Buffer.from(await pdf.save()),
      };
    }),
  );
  await page.goto(api + "/app");
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible({
    timeout: 120000,
  });
  await page.getByRole("button", { name: "New notebook", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Notebook title" })
    .fill(notebookTitle);
  await page
    .getByRole("button", { name: "Create notebook", exact: true })
    .click();
  await page.getByLabel("Upload sources", { exact: true }).setInputFiles(files);
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible({
    timeout: 120000,
  });
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  await page
    .getByRole("button", { name: "Expand Agent to full screen", exact: true })
    .click();
  const form = page.getByRole("form", { name: "New agent task" });
  await form.getByText("Sources & files", { exact: true }).click();
  await form.getByText("Choose notebook sources", { exact: true }).click();
  const picker = form.locator(".agent-inline-sources");
  for (const source of sources)
    await picker.getByLabel(source.name, { exact: true }).check();
  await picker.getByLabel(/Store the selected extracted text/).check();
  await picker.getByRole("button", { name: "Save source permissions" }).click();
  await expect(
    page.getByText("Source permissions updated.", { exact: true }),
  ).toBeVisible();
  await form.getByText("Choose notebook sources", { exact: true }).click();
  await form.getByText("Sources & files", { exact: true }).click();
  await expect(
    form.getByRole("button", {
      name: `${sources.length} ${sources.length === 1 ? "source" : "sources"}`,
      exact: true,
    }),
  ).toBeVisible();
}

export async function startLiveNotebookTask(
  page: Page,
  api: string,
  task: { title: string; prompt: string; instructions: string; team?: boolean },
): Promise<string> {
  const form = page.getByRole("form", { name: "New agent task" });
  await form.getByLabel("What should I do?", { exact: true }).fill(task.prompt);
  await form
    .getByRole("button", {
      name: task.team ? "Automatic team" : "One agent",
      exact: true,
    })
    .click();
  await form
    .getByLabel("Agent instructions", { exact: true })
    .fill(task.instructions);
  await form.getByText("Task settings", { exact: true }).click();
  await form.getByLabel("Task name", { exact: true }).fill(task.title);
  await form.getByText("Task settings", { exact: true }).click();
  const submitted = page.waitForResponse(
    (response) =>
      response.url() === api + "/api/agent/task" &&
      response.request().method() === "POST",
  );
  await form
    .getByRole("button", { name: "Start research", exact: true })
    .click();
  const response = await submitted;
  expect(response.ok(), "The application accepted the task").toBeTruthy();
  const { id } = await response.json();
  expect(typeof id).toBe("string");
  return id;
}

export async function saveLiveNotebookReport(
  page: Page,
  run: AgentRun,
  directory: string,
) {
  const result = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: run.title, exact: true }),
  });
  await result
    .getByRole("button", { name: "Save report to Notes", exact: true })
    .click();
  const saved = result.getByRole("button", {
    name: "Saved to Notes",
    exact: true,
  });
  await expect(saved).toBeDisabled();
  const pending = page.waitForEvent("download");
  await result
    .getByRole("button", { name: "Download report", exact: true })
    .click();
  const download = await pending;
  const reportPath = path.join(directory, download.suggestedFilename());
  await download.saveAs(reportPath);
  const report = await readFile(reportPath, "utf8");
  expect(report).toContain(run.answer);
  const cited = citationReferences(run.answer, run.citations);
  for (const source of run.citations.filter((c) => cited.includes(c.id))) {
    expect(report).toContain(`[${source.id}] ${source.sourceName}`);
  }
  await page.reload();
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page
    .getByRole("button", { name: `Inspect ${run.title}`, exact: true })
    .click();
  await expect(saved).toBeDisabled();
  return reportPath;
}
