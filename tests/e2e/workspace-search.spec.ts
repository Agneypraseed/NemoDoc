import { test, expect } from "./fixtures";

test("the contents, reader and conversation share a workspace with keyboard search", async ({
  page,
}) => {
  let searches = 0;
  await page.route("**/api/search", (route) => {
    searches++;
    return route.fulfill({
      json: {
        mode: "keyword",
        citations: [
          {
            id: 1,
            sourceId: "sample-paper",
            sourceName: "Designing for human attention.pdf",
            page: 2,
            text: "Every interface asks for a little of our attention.",
          },
        ],
      },
    });
  });
  await page.goto("/app");
  const contents = page.getByRole("navigation", { name: "Contents" });
  const reader = page.getByRole("region", { name: "Document reader" });
  const chat = page.getByRole("complementary", { name: "Notebook assistant" });
  await expect(contents).toBeVisible();
  await expect(chat).toBeVisible();
  const left = await contents.boundingBox();
  const center = await reader.boundingBox();
  const right = await chat.boundingBox();
  expect(left!.x + left!.width).toBeLessThanOrEqual(center!.x);
  expect(center!.x + center!.width).toBeLessThanOrEqual(right!.x);
  const thirdPage = contents.getByRole("button", { name: /^3 / });
  await thirdPage.click();
  const counter = page.getByRole("textbox", { name: "Page number" });
  await expect(counter).toHaveValue("3");
  await expect(thirdPage).toHaveAttribute("aria-current", "page");
  const search = page.getByRole("combobox", { name: "Search notebook" });
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  expect((await search.boundingBox())!.y).toBeLessThan(center!.y);
  const options = page.getByRole("listbox", { name: "Notebook suggestions" });
  await expect(options).toBeVisible();
  await search.press("ArrowDown");
  const prompt = await options
    .getByRole("option", { selected: true })
    .innerText();
  await page.screenshot({ path: "test-results/workspace-suggestions.png" });
  await search.press("Enter");
  const reply = page.getByRole("textbox", { name: "Ask about your sources" });
  await expect(reply).toBeFocused();
  await expect(reply).toHaveValue(prompt);
  await expect(options).toBeHidden();
  expect(searches).toBe(0);
  await search.fill("attention");
  await search.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Search your sources" });
  await expect(dialog.getByRole("textbox")).toHaveValue("attention");
  await dialog.locator(".semantic-results button").click();
  await expect(counter).toHaveValue("2");
  expect(searches).toBe(1);
});

test("a sidebar note opens in the center while Ask keeps the note visible", async ({
  page,
}) => {
  await page.goto("/app");
  const sidebar = page.getByRole("complementary", { name: "Notebook sidebar" });
  await sidebar.getByRole("button", { name: "Write a note" }).click();
  await page
    .getByRole("textbox", { name: "Notebook notes" })
    .fill("Remember the **main point**.");
  await sidebar.getByRole("button", { name: "Notebook notes" }).click();
  await expect(page.getByRole("article").locator("strong")).toHaveText(
    "main point",
  );
  await page
    .getByRole("combobox", { name: "Search notebook" })
    .fill("Explain attention");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Ask about your sources" }),
  ).toHaveValue("Explain attention");
  await expect(page.getByRole("article")).toBeVisible();
  await page.getByRole("button", { name: "Back to reader" }).click();
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
});
