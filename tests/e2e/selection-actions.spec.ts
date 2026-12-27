import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

async function selectedActions(page: Page) {
  await page.goto("/app");
  const counter = page.getByRole("textbox", {
    name: "Page number",
    exact: true,
  });
  await counter.fill("2");
  await counter.press("Enter");
  const line = page
    .locator('[data-page="2"] .textLayer span')
    .filter({ hasText: "Every interface" })
    .first();
  await expect(line).toBeVisible();
  const quote = await line.evaluate((el) => {
    const selection = window.getSelection()!;
    selection.selectAllChildren(el);
    return selection.toString().trim();
  });
  await page.locator(".page-scroller").dispatchEvent("mouseup");
  const toolbar = page.getByRole("toolbar", { name: "Selected text actions" });
  await toolbar.getByRole("button", { name: "Ask AI", exact: true }).click();
  await expect(
    toolbar.getByRole("textbox", { name: "Ask about selected passage" }),
  ).toBeFocused();
  return { toolbar, quote };
}

for (const [action, prompt] of [
  ["Explain simply", "plain language"],
  ["Explain the math", "math in this passage step by step"],
]) {
  test(`${action} keeps the selected quote and page in the chat request`, async ({
    page,
  }) => {
    if (action === "Explain the math")
      await page.setViewportSize({ width: 375, height: 812 });
    await page.route("**/api/chat", (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: 'event: delta\ndata: "A focused explanation."\n\nevent: done\ndata: {}\n\n',
      }),
    );
    const { toolbar, quote } = await selectedActions(page);
    expect(
      await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const request = page.waitForRequest("**/api/chat");
    await toolbar.getByRole("button", { name: action, exact: true }).click();
    const body = (await request).postDataJSON();
    expect(body.question).toContain(prompt);
    expect(body.selection).toMatchObject({
      quote,
      page: 2,
      sourceId: "sample-paper",
    });
    await expect(toolbar).toBeHidden();
    await expect(page.locator(".message.assistant")).toContainText(
      "A focused explanation.",
    );
  });
}

test("generating a flashcard sends only the selection and saves its source in Studio", async ({
  page,
}) => {
  const card = {
    question: "What do interfaces ask for?",
    answer: "A little attention.",
  };
  await page.route("**/api/flashcard", (route) =>
    route.fulfill({ json: card }),
  );
  const { toolbar, quote } = await selectedActions(page);
  const request = page.waitForRequest("**/api/flashcard");
  await toolbar.getByRole("button", { name: "Generate flashcard" }).click();
  expect((await request).postDataJSON()).toEqual({ quote });
  await expect(toolbar).toBeHidden();
  const question = page.getByRole("button", { name: "Flashcard question" });
  await expect(question).toContainText(card.question);
  await question.click();
  await expect(
    page.getByRole("button", { name: "Flashcard answer" }),
  ).toContainText(card.answer);
  await expect(page.locator(".study-citations button")).toHaveAttribute(
    "title",
    quote,
  );
  await page.reload();
  await page.getByRole("button", { name: "Studio", exact: true }).click();
  await page.getByLabel("Saved study material").selectOption({ index: 1 });
  await expect(question).toContainText(card.question);
});
