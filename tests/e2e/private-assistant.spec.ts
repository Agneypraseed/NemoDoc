import { PDFDocument } from "pdf-lib";
import { test, expect } from "./fixtures";
import {
  closeLoopback,
  localModel,
  privateFact,
  privateOllamaFixture,
} from "../private-ollama-fixture";

test("private file assistant reads a selected PDF using only the local Ollama connection", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const runtime = await privateOllamaFixture();
  const unexpectedRequests: string[] = [];
  try {
    await page.goto("/app");
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page
      .getByRole("button", { name: "Private files", exact: true })
      .click();
    const panel = page.getByRole("region", {
      name: "Private file assistant",
      exact: true,
    });
    const origin = new URL(page.url()).origin;
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (!["http:", "https:"].includes(url.protocol)) return;
      if (
        url.origin !== origin ||
        (req.postData()?.includes(privateFact) &&
          url.pathname !== "/api/private-assistant/ask")
      )
        unexpectedRequests.push(url.pathname);
    });
    await panel.getByLabel("Local Ollama port").fill(String(runtime.port));
    await panel.getByRole("button", { name: "Find local models" }).click();
    await expect(
      panel.getByRole("combobox", { name: "Local model", exact: true }),
    ).toHaveValue(localModel);
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText(privateFact);
    await panel.getByLabel("Private files", { exact: true }).setInputFiles([
      {
        name: "orchard.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(await pdf.save()),
      },
      {
        name: "discard.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Excluded orchard annex marker."),
      },
    ]);
    await panel.getByRole("button", { name: "Remove discard.txt" }).click();
    await panel
      .getByLabel("Question about private files")
      .fill("How many rain gauges does the orchard have?");
    await panel.getByRole("button", { name: "Ask local model" }).click();
    const result = panel.getByRole("article", { name: "Private answer" });
    await expect(result).toContainText("37 rain gauges [1]");
    await result.getByText("[1] orchard.pdf · Page 1", { exact: true }).click();
    await expect(result.locator("blockquote")).toHaveText(privateFact);
    const chat = runtime.observed.filter((r) => r.path === "/api/chat");
    expect(chat).toHaveLength(1);
    expect(JSON.stringify(chat[0].body)).toContain(privateFact);
    expect(JSON.stringify(chat[0].body)).not.toContain(
      "Excluded orchard annex marker",
    );
    expect(runtime.observed.every((r) => !r.authorization)).toBe(true);
    await page.reload();
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    await page
      .getByRole("button", { name: "Private files", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: "Remove orchard.pdf" }),
    ).toHaveCount(0);
    await expect(
      panel.getByRole("article", { name: "Private answer" }),
    ).toHaveCount(0);
    expect(unexpectedRequests).toEqual([]);
  } finally {
    await closeLoopback(runtime.server);
  }
});
