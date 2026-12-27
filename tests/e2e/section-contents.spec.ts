import type { Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { expect, test } from "./fixtures";

const pages = [
  "Chapter 1: Marshes",
  "1.1 Sea Level",
  "Marsh plants slow the incoming tide.",
  "Chapter 2: Forests",
  "2.1 Species",
];
const sections = [
  { title: pages[0], start: 1, end: 3 },
  { title: pages[1], start: 2, end: 3 },
  { title: pages[3], start: 4, end: 5 },
  { title: pages[4], start: 5, end: 5 },
];

async function openChapters(page: Page, failFirst = false) {
  const file = await PDFDocument.create();
  for (const text of pages)
    file.addPage().drawText(text, { x: 40, y: 680, size: 12 });
  const batches: (typeof sections)[] = [];
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { configured: true, model: "test-nemotron", local: true },
    }),
  );
  await page.route("**/api/suggestions", (route) =>
    route.fulfill({
      json: {
        questions: [
          "What is a marsh?",
          "What changes sea level?",
          "Which plants slow the tide?",
          "What is a forest?",
          "Which species live in forests?",
        ],
      },
    }),
  );
  await page.route("**/api/section-summaries", (route) => {
    const { sources, sections: batch } = route.request().postDataJSON();
    expect(sources).toHaveLength(1);
    expect(sources[0].name).toBe("Habitats.pdf");
    expect(sources[0].pages).toEqual(pages);
    batches.push(batch);
    if (failFirst && batches.length === 1)
      return route.fulfill({ status: 502, json: { error: "Try again." } });
    const summaries = batch.map(
      ({ start, end, title }: (typeof sections)[number]) => ({
        start,
        end,
        summary: `Overview of ${title}.`,
      }),
    );
    return route.fulfill({ json: { summaries } });
  });
  await page.goto("/app");
  await expect(page.locator(".upload-disclosure")).toBeVisible();
  await page.getByLabel("Upload sources").setInputFiles({
    name: "Habitats.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await file.save()),
  });
  await expect(page.locator(".reader-file")).toContainText("Habitats");
  const contents = page.getByRole("navigation", { name: "Contents" });
  return {
    batches,
    contents,
    child: contents.getByRole("button", {
      name: "2 1.1 Sea Level",
      exact: true,
    }),
    childSummary: contents.getByText("Overview of 1.1 Sea Level.", {
      exact: true,
    }),
  };
}

test("detected chapters collapse, navigate and reuse saved section summaries", async ({
  page,
}) => {
  const { batches, contents, child, childSummary } = await openChapters(page);
  const toggle = contents.getByRole("button", {
    name: "Summaries",
    exact: true,
  });
  await expect(childSummary).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(batches).toHaveLength(1);
  expect(batches[0]).toHaveLength(sections.length);
  expect(batches[0]).toEqual(expect.arrayContaining(sections));
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(childSummary).toBeHidden();
  await expect(child).toBeVisible();
  await toggle.click();
  await expect(childSummary).toBeVisible();

  const collapse = contents.getByRole("button", {
    name: "Collapse Chapter 1: Marshes",
  });
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await collapse.press("Enter");
  await expect(child).toBeHidden();
  await expect(childSummary).toBeHidden();
  const expand = contents.getByRole("button", {
    name: "Expand Chapter 1: Marshes",
  });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expand.click();
  await child.click();
  await expect(
    page.getByRole("textbox", { name: "Page number", exact: true }),
  ).toHaveValue("2");
  await expect(child).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(childSummary).toBeVisible();
  await expect(
    contents.getByText("Overview of Chapter 1: Marshes.", { exact: true }),
  ).toBeVisible();
  expect(batches).toHaveLength(1);
});

test("a failed summary batch leaves chapter navigation working and can be retried", async ({
  page,
}) => {
  const { batches, contents, child, childSummary } = await openChapters(
    page,
    true,
  );
  const retry = contents.getByRole("button", { name: "Retry summaries" });
  await expect(retry).toBeVisible();
  await child.click();
  await expect(child).toHaveAttribute("aria-current", "page");
  expect(batches).toHaveLength(1);
  await retry.click();
  await expect(childSummary).toBeVisible();
  await expect(retry).toBeHidden();
  expect(batches).toHaveLength(2);
});
