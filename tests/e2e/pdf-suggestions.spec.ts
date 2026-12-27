import { PDFDocument } from "pdf-lib";
import { test, expect } from "./fixtures";
import { openReaderTools } from "./reader-tools";

async function pdf(name: string, text: string) {
  const file = await PDFDocument.create();
  const page = file.addPage();
  if (text) page.drawText(text, { x: 40, y: 680, size: 12 });
  return {
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(await file.save()),
  };
}
const questions = [
  "How do tides affect a coastal marsh?",
  "What can survive in salt water?",
  "How do marsh plants reduce erosion?",
  "What makes the sediment stable?",
  "How does a marsh protect the shore?",
  "Why does the tide change salinity?",
];

test.beforeEach(async ({ page }) => {
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { configured: true, model: "test-nemotron", local: true },
    }),
  );
  await page.goto("/app");
  await expect(page.locator(".upload-disclosure")).toBeVisible();
});

test("batch uploads generate once per PDF, preserve bookmarks and reuse the active PDF's questions after reload", async ({
  page,
}) => {
  const calls: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const other = questions
    .slice(0, 5)
    .map((text) => text.replace(/marsh/g, "wetland"));
  await page.route("**/api/suggestions", async (route) => {
    const { sources } = route.request().postDataJSON();
    expect(sources).toHaveLength(1);
    expect(Object.keys(sources[0]).sort()).toEqual(["id", "name", "pages"]);
    const { name, pages } = sources[0];
    calls.push(name);
    expect(pages).toEqual([
      name === "Marsh.pdf"
        ? "Tides affect a coastal marsh."
        : "Tides affect a coastal wetland.",
    ]);
    if (name === "Marsh.pdf") await blocked;
    await route.fulfill({
      json: { questions: name === "Marsh.pdf" ? questions : other },
    });
  });
  await page
    .getByLabel("Upload sources")
    .setInputFiles([
      await pdf("Marsh.pdf", "Tides affect a coastal marsh."),
      await pdf("Wetland.pdf", "Tides affect a coastal wetland."),
    ]);
  await expect(page.locator(".reader-file")).toContainText("Wetland");
  const search = page.getByRole("combobox", { name: "Search notebook" });
  const options = page.getByRole("listbox").getByRole("option");
  await search.click();
  await expect(page.locator(".workspace-suggestions")).toContainText(
    "Generating",
  );
  expect(calls).toEqual(["Marsh.pdf"]);
  await search.press("Escape");
  await page.getByRole("button", { name: /Marsh PDF/ }).click();
  const bookmark = page.getByRole("button", { name: "Bookmark current page" });
  await bookmark.click();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  release();
  await search.click();
  await expect(options).toHaveText(questions);
  await options.nth(1).click();
  await expect(
    page.getByRole("textbox", { name: "Ask about your sources" }),
  ).toHaveValue(questions[1]);
  await page.getByRole("button", { name: "Suggestions", exact: true }).click();
  await expect(
    page.locator("#chat-suggestions .prompt-cards button"),
  ).toHaveText(questions);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Wetland PDF/ }).click();
  await search.click();
  await expect(options).toHaveText(other);
  await page.reload();
  await search.click();
  await expect(options).toHaveText(other);
  await page.getByRole("button", { name: /Marsh PDF/ }).click();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await search.click();
  await expect(options).toHaveText(questions);
  await search.fill("erosion");
  await expect(options).toHaveText(["Search for “erosion”", questions[2]]);
  expect(calls).toEqual(["Marsh.pdf", "Wetland.pdf"]);
});

test("a failed request leaves the PDF readable and retries only on demand", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/suggestions", (route) => {
    calls++;
    return calls === 1
      ? route.fulfill({ status: 502, json: { error: "Provider unavailable" } })
      : route.fulfill({ json: { questions } });
  });
  await page
    .getByLabel("Upload sources")
    .setInputFiles(await pdf("Tides.pdf", "Marsh plants reduce erosion."));
  await expect(page.locator(".reader-file")).toContainText("Tides");
  await expect(page.locator(".textLayer")).toContainText("Marsh plants");
  const search = page.getByRole("combobox", { name: "Search notebook" });
  await search.click();
  const retry = page.getByRole("option", {
    name: "Retry generating PDF questions",
  });
  await expect(retry).toBeVisible();
  await search.press("Escape");
  await search.click();
  expect(calls).toBe(1);
  await retry.click();
  await expect(page.getByRole("option")).toHaveText(questions);
  expect(calls).toBe(2);
});

test("an offline upload waits for an explicit request after connecting", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/suggestions", (route) => {
    calls++;
    return route.fulfill({ json: { questions } });
  });
  await page.route(
    "**/api/status",
    (route) => route.fulfill({ json: { configured: false, local: false } }),
    { times: 1 },
  );
  await page.reload();
  await page
    .getByLabel("Upload sources")
    .setInputFiles(await pdf("Offline.pdf", "Tidal marshes protect coasts."));
  await expect(page.locator(".reader-file")).toContainText("Offline");
  await page.reload();
  await expect(page.locator(".upload-disclosure")).toBeVisible();
  await page.getByRole("combobox", { name: "Search notebook" }).click();
  const generate = page.getByRole("option", {
    name: "Generate questions from this PDF",
  });
  await expect(generate).toBeVisible();
  expect(calls).toBe(0);
  await generate.click();
  await expect(page.getByRole("option")).toHaveText(questions);
  expect(calls).toBe(1);
});

test("a scan waits for OCR and sends the newly recognized text", async ({
  page,
}) => {
  const text = "Marsh plants stabilize sediment.";
  await page.route("**/api/ocr", (route) =>
    route.fulfill({ json: { text, regions: [] } }),
  );
  const calls: string[][] = [];
  await page.route("**/api/suggestions", (route) => {
    calls.push(route.request().postDataJSON().sources[0].pages);
    return route.fulfill({ json: { questions } });
  });
  await page
    .getByLabel("Upload sources")
    .setInputFiles(await pdf("Scan.pdf", ""));
  await expect(page.locator(".reader-file")).toContainText("Scan");
  await openReaderTools(page);
  const recognize = page.getByRole("button", { name: "Recognize page text" });
  await expect(recognize).toBeEnabled();
  expect(calls).toHaveLength(0);
  await recognize.click();
  await expect(page.locator(".chat-welcome")).toContainText(questions[0]);
  expect(calls).toEqual([[text]]);
});

async function chapters() {
  const file = await PDFDocument.create();
  for (const text of [
    "Chapter 1: Marshes",
    "Tidal marshes protect the coast.",
    "Chapter 2: Forests",
    "Oak trees provide shade.",
  ])
    file.addPage().drawText(text, { x: 40, y: 680, size: 12 });
  return {
    name: "Habitats.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await file.save()),
  };
}

test("the section tab follows scrolling, caches each range, and keeps the full PDF questions separate", async ({
  page,
}) => {
  const calls: string[][] = [];
  const forests = questions.map((question) =>
    question.replace(/marsh/g, "forest"),
  );
  const overview = questions.map((question) =>
    question.replace(/marsh/g, "habitat"),
  );
  await page.route("**/api/suggestions", (route) => {
    const { sources, startPage } = route.request().postDataJSON();
    const pages = sources[0].pages;
    expect(startPage).toBe(
      pages.length === 4 ? undefined : pages[0].includes("Forests") ? 3 : 1,
    );
    calls.push(pages);
    return route.fulfill({
      json: {
        questions:
          pages.length === 4
            ? overview
            : pages[0].includes("Forests")
              ? forests
              : questions,
      },
    });
  });
  await page.getByLabel("Upload sources").setInputFiles(await chapters());
  await expect(page.locator(".reader-file")).toContainText("Habitats");
  await expect(page.locator(".chat-welcome")).toContainText(overview[0]);
  const search = page.getByRole("combobox", { name: "Search notebook" });
  const scoped = page.getByRole("tab", { name: "This section" });
  const whole = page.getByRole("tab", { name: "Entire document" });
  const options = page.getByRole("listbox").getByRole("option");
  const heading = page.locator(".workspace-section-heading");
  await search.click();
  await expect(scoped).toHaveAttribute("aria-selected", "true");
  await expect(heading).toContainText("Chapter 1");
  await expect(heading).toContainText("Pages 1–2");
  await expect(options).toHaveText(questions);
  expect(calls[1]).toEqual(calls[0].slice(0, 2));
  await search.press("Tab");
  await expect(scoped).toBeFocused();
  await scoped.press("ArrowRight");
  await expect(whole).toHaveAttribute("aria-selected", "true");
  await expect(options).toHaveText(overview);
  await scoped.click();
  await expect(options).toHaveText(questions);
  const scrollTo = async (position: number) => {
    await page
      .locator(`.document-page[data-page="${position}"]`)
      .evaluate((element) => element.scrollIntoView({ block: "start" }));
    await expect(
      page.getByRole("textbox", { name: "Page number", exact: true }),
    ).toHaveValue(String(position));
  };
  await scrollTo(3);
  await expect(heading).toContainText("Chapter 2");
  await expect(options).toHaveText(forests);
  expect(calls[2]).toEqual(calls[0].slice(2));
  await scrollTo(2);
  await expect(heading).toContainText("Chapter 1");
  await expect(options).toHaveText(questions);
  await options.nth(1).click();
  await expect(
    page.getByRole("textbox", { name: "Ask about your sources" }),
  ).toHaveValue(questions[1]);
  await page.reload();
  await expect(page.locator(".reader-file")).toContainText("Habitats");
  await search.click();
  await expect(heading).toContainText("Chapter 1");
  await expect(options).toHaveText(questions);
  await scrollTo(3);
  await expect(options).toHaveText(forests);
  await whole.click();
  await expect(options).toHaveText(overview);
  expect(calls).toHaveLength(3);
});

test("section errors can be retried without discarding document questions", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/suggestions", (route) => {
    calls++;
    return calls === 2
      ? route.fulfill({ status: 502, json: { error: "Offline" } })
      : route.fulfill({ json: { questions } });
  });
  await page.getByLabel("Upload sources").setInputFiles(await chapters());
  await expect(page.locator(".reader-file")).toContainText("Habitats");
  const search = page.getByRole("combobox", { name: "Search notebook" });
  await search.click();
  const retry = page.getByRole("option", {
    name: "Retry generating section questions",
  });
  await expect(retry).toBeVisible();
  await page.getByRole("tab", { name: "Entire document" }).click();
  await expect(page.getByRole("option")).toHaveText(questions);
  await page.getByRole("tab", { name: "This section" }).click();
  await retry.click();
  await expect(page.getByRole("option")).toHaveText(questions);
  expect(calls).toBe(3);
});
