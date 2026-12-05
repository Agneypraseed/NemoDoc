import { test, expect } from "./fixtures";

test("saving a completed answer and editing notes during a pending chat response survive completion and reload", async ({
  page,
}) => {
  let markSecondRequest!: () => void;
  const secondRequest = new Promise<void>((resolve) => {
    markSecondRequest = resolve;
  });
  let finishSecond!: () => void;
  const secondResponse = new Promise<void>((resolve) => {
    finishSecond = resolve;
  });
  let requests = 0;
  await page.route("**/api/chat", async (route) => {
    const first = ++requests === 1;
    if (!first) {
      markSecondRequest();
      await secondResponse;
    }
    await route.fulfill({
      contentType: "text/event-stream",
      body: `event: delta\ndata: ${JSON.stringify(first ? "First completed answer." : "Second completed answer.")}\n\nevent: done\ndata: {}\n\n`,
    });
  });

  try {
    await page.goto("/app");
    const input = page.getByRole("textbox", { name: "Ask about your sources" });
    await input.fill("First question");
    await input.press("Enter");
    const firstAnswer = page
      .locator(".message.assistant")
      .filter({ hasText: "First completed answer." });
    const save = firstAnswer.getByRole("button", {
      name: "Save to Notes",
      exact: true,
    });
    await expect(save).toBeEnabled();

    await input.fill("Second question");
    await input.press("Enter");
    await secondRequest;
    await save.click();
    await expect(
      firstAnswer.getByRole("button", { name: "Saved", exact: true }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    await page.getByRole("button", { name: "Notebook", exact: true }).click();
    const notebookNotes = page.getByRole("textbox", {
      name: "Notebook notes",
      exact: true,
    });
    await expect(notebookNotes).toHaveValue(/First completed answer/);
    await notebookNotes.fill(
      "Handwritten notes.\n\n" + (await notebookNotes.inputValue()),
    );
    await page.getByRole("button", { name: "Chat", exact: true }).click();

    finishSecond();
    await expect(
      page
        .locator(".message.assistant")
        .filter({ hasText: "Second completed answer." })
        .getByRole("button", { name: "Save to Notes", exact: true }),
    ).toBeEnabled();
    await page.reload();
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(
      firstAnswer.getByRole("button", { name: "Saved", exact: true }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    await page.getByRole("button", { name: "Notebook", exact: true }).click();
    await expect(notebookNotes).toHaveValue(
      /^Handwritten notes\.[\s\S]*First completed answer\./,
    );
    expect(requests).toBe(2);
  } finally {
    finishSecond();
  }
});

test("interrupted answer stays unsaveable after reload and backup restore", async ({
  page,
}) => {
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'event: delta\ndata: "An unfinished answer"\n\n',
    }),
  );
  await page.goto("/app");
  const input = page.getByRole("textbox", { name: "Ask about your sources" });
  await input.fill("Explain attention");
  await input.press("Enter");
  await expect(page.locator(".message.assistant")).toContainText(
    "An unfinished answer",
  );
  await expect(
    page.getByText("The answer was interrupted. Please try again.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save to Notes" })).toHaveCount(
    0,
  );
  await page.reload();
  await expect(page.locator(".message.assistant")).toContainText(
    "An unfinished answer",
  );
  await expect(page.getByRole("button", { name: "Save to Notes" })).toHaveCount(
    0,
  );
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Notebook actions", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Back up notebook", exact: true })
    .click();
  const file = await (await downloading).path();
  await page
    .getByLabel("Restore notebook backup", { exact: true })
    .setInputFiles(file!);
  await expect(page.getByRole("status")).toContainText("1 notebook restored");
  await page.getByRole("button", { name: /^All notebooks/ }).click();
  await page
    .getByRole("button", { name: /Sample notebook \(restored\)/ })
    .click();
  await expect(page.locator(".message.assistant")).toContainText(
    "An unfinished answer",
  );
  await expect(page.getByRole("button", { name: "Save to Notes" })).toHaveCount(
    0,
  );
});
test("restored cancelled passage keeps recovery actions without offering Save to Notes", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(
    page.getByRole("button", { name: "Chat", exact: true }),
  ).toBeVisible();
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("nemodoc", 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("notebooks", "readwrite");
      const store = transaction.objectStore("notebooks");
      const request = store.get("welcome");
      request.onsuccess = () => {
        const messages = [
          {
            id: "passage-question",
            role: "user",
            content: "Explain this passage",
          },
          {
            id: "cancelled-passage",
            role: "assistant",
            content: "Partial answer",
            cancelled: true,
          },
        ];
        store.put({
          ...request.result,
          messages,
          passageNotes: [
            {
              id: "passage",
              sourceId: "sample-paper",
              page: 1,
              quote: "Evidence",
              rects: [],
              question: messages[0].content,
              answerMode: "quick",
              model: "fixture-nemotron",
              messages,
              createdAt: 1,
              topic: true,
            },
          ],
        });
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
  await page.reload();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const answer = page.locator("#chat-message-cancelled-passage");
  await expect(answer.getByText("Partial answer", { exact: true })).toBeVisible();
  await expect(
    answer.getByRole("button", { name: "Add to Notes" }),
  ).toHaveCount(0);
  await expect(
    answer.getByRole("button", { name: "Regenerate" }),
  ).toBeEnabled();
  await expect(answer.getByRole("button", { name: "Copy" })).toBeEnabled();
});
