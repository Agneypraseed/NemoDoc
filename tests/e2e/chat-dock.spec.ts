import { test, expect } from "./fixtures";

test("chat can close without losing a draft; sidebar input sends and suggestions appear only on demand", async ({
  page,
}) => {
  let calls = 0;
  let rewrites = 0;
  let submittedQuestion = "";
  await page.route("**/api/prompt/rewrite", (route) => {
    rewrites++;
    return route.fulfill({
      status: 503,
      json: { error: "Rewriting is unavailable" },
    });
  });
  await page.route("**/api/chat", (route) => {
    calls++;
    submittedQuestion = route.request().postDataJSON().question;
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'event: sources\ndata: [{"id":1,"sourceId":"sample-paper","sourceName":"Designing for human attention.pdf","page":3,"text":"Vertical scrolling supports continuous reading."}]\n\nevent: delta\ndata: "Vertical scrolling supports continuous reading. [1]"\n\nevent: done\ndata: {}\n\n',
    });
  });
  await page.goto("/app");
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible({
    timeout: 15_000,
  });
  const assistant = page.getByRole("complementary", {
    name: "Notebook assistant",
  });
  const input = page.getByRole("textbox", { name: "Ask about your sources" });
  await expect(
    page.getByRole("region", { name: "Suggested questions" }),
  ).toHaveCount(0);
  await input.fill("Keep this thought");
  await expect(assistant).toBeVisible();
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await expect(assistant).toBeHidden();
  await expect(input).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Chat", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(input).toHaveValue("Keep this thought");
  await page.getByRole("button", { name: "Suggestions", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Suggested questions" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Summarize sources/ }).click();
  await expect(input).toHaveValue("Summarize the key ideas in my sources.");
  expect(calls).toBe(0);
  await expect(assistant).toBeVisible();
  await expect(input).toBeFocused();
  await input.press("Enter");
  await expect(assistant).toBeVisible();
  await expect(page.locator(".message.assistant")).toContainText(
    "Vertical scrolling",
  );
  expect(calls).toBe(1);
  expect(rewrites).toBe(0);
  expect(submittedQuestion).toBe("Summarize the key ideas in my sources.");
  await expect(page.locator(".message.user")).toHaveText(submittedQuestion);
  await page.getByRole("button", { name: "Save to Notes" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await page.getByRole("button", { name: "Notebook", exact: true }).click();
  const notes = page.getByRole("textbox", { name: "Notebook notes" });
  await expect(notes).toContainText("Summarize the key ideas in my sources.");
  await expect(notes).toContainText(
    "Vertical scrolling supports continuous reading",
  );
  await expect(notes).toContainText(
    "Designing for human attention.pdf — page 3",
  );
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".message.assistant")).toContainText(
    "Vertical scrolling",
  );
  await page.locator(".inline-citation").click();
  await expect(
    page.getByRole("textbox", { name: "Page number", exact: true }),
  ).toHaveValue("3");
  await expect(page.locator('[data-page="3"] canvas')).toBeVisible();
  await page.getByRole("button", { name: "Suggestions", exact: true }).click();
  await page.screenshot({
    path: "test-results/chat-dock-desktop.png",
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("region", { name: "Suggested questions" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Suggestions", exact: true }).click();
  await page.locator(".reader-file").click();
  await expect(
    page.getByRole("region", { name: "Suggested questions" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await input.fill("Ask while reviewing notes");
  await expect(input).toBeVisible();
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await page.reload();
  await expect(assistant).toBeHidden();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".message.assistant")).toContainText(
    "Vertical scrolling",
  );
  await expect(page.getByRole("button", { name: "Saved" })).toBeDisabled();
});

test("mobile chat and on-demand cards fit the viewport and the panel stays above the input", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'event: sources\ndata: [{"id":1,"sourceId":"sample-paper","sourceName":"Designing for human attention.pdf","page":3,"text":"Vertical scrolling supports continuous reading."}]\n\nevent: delta\ndata: "Vertical scrolling supports continuous reading. [1]"\n\nevent: done\ndata: {}\n\n',
    }),
  );
  await page.goto("/app");
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
  const input = page.getByRole("textbox", { name: "Ask about your sources" });
  await expect(input).toBeHidden();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const assistant = page.getByRole("complementary", {
    name: "Notebook assistant",
  });
  await expect(assistant).toBeVisible();
  const box = await assistant.boundingBox();
  const close = await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .boundingBox();
  expect(close!.x + close!.width).toBeLessThanOrEqual(box!.x + box!.width);
  const dock = await page.locator(".workspace-chat").boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(dock!.y);
  await input.fill("What does this source say?");
  await input.press("Enter");
  await expect(assistant.locator(".message.assistant")).toContainText(
    "Vertical scrolling",
  );
  const answeredBox = await assistant.boundingBox();
  expect(Math.abs(answeredBox!.width - box!.width)).toBeLessThan(2);
  expect(Math.abs(answeredBox!.height - box!.height)).toBeLessThan(2);
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await input.fill("A thought to come back to");
  await page.getByRole("button", { name: "Suggestions", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Suggested questions" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/chat-dock-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Close suggestions", exact: true })
    .click();
  await expect(input).toHaveValue("A thought to come back to");
  await assistant.locator(".inline-citation").click();
  await expect(assistant).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Page number" })).toHaveValue(
    "3",
  );
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(input).toHaveValue("A thought to come back to");
});
