import { test, expect } from "./fixtures";
import { openReaderTools } from "./reader-tools";

test("source updates cannot resurrect removed files and failed Undo rolls back every record", async ({
  page,
}) => {
  await page.goto("/notebooks");
  const result = await page.evaluate(async () => {
    const modulePath = "/src/lib/storage.ts";
    const { storage } = (await import(
      modulePath
    )) as typeof import("../../src/lib/storage");
    const source = {
      id: "source",
      notebookId: "book",
      name: "Fixture.pdf",
      kind: "pdf" as const,
      pages: ["Page one", "Page two"],
      blob: new Blob(["fixture"]),
      size: 7,
      createdAt: 1,
    };
    const notebook = {
      id: "book",
      title: "Fixture",
      description: "",
      notes: "Keep these notes",
      createdAt: 1,
      messages: [],
    };
    const annotation = {
      id: "annotation",
      sourceId: source.id,
      page: 1,
      quote: "Page one",
      note: "My note",
      color: "mint" as const,
      rects: [],
      createdAt: 1,
    };
    await storage.restore({
      notebooks: [notebook],
      sources: [source],
      annotations: [annotation],
      artifacts: [],
    });
    await storage.updateSource(source.id, { bookmarks: [2] });
    await storage.updateSource(source.id, {
      readingState: { page: 2, mode: "book", zoom: 110, fraction: 0.2 },
    });
    const before = await storage.read();
    const removed = (await storage.removeSource(source.id))!;
    await storage.updateSource(source.id, { bookmarks: [1] });
    await storage.annotation(annotation);
    await storage.replaceAnnotations([], [annotation]);
    const afterRemoval = await storage.read();
    const put = IDBObjectStore.prototype.put;
    let failed = false;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "annotations")
        throw new DOMException("Fixture storage full", "QuotaExceededError");
      return key === undefined
        ? put.call(this, value)
        : put.call(this, value, key);
    };
    try {
      await storage.restoreSource(removed);
    } catch {
      failed = true;
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const afterFailure = await storage.read();
    await storage.restoreSource(removed);
    const afterUndo = await storage.read();
    return { before, afterRemoval, afterFailure, afterUndo, failed };
  });
  expect(result.before.sources[0].bookmarks).toEqual([2]);
  expect(result.before.sources[0].readingState?.page).toBe(2);
  expect(result.afterRemoval.sources).toHaveLength(0);
  expect(result.afterRemoval.annotations).toHaveLength(0);
  expect(result.afterRemoval.notebooks[0].notes).toContain("My note");
  expect(result.failed).toBe(true);
  expect(result.afterFailure).toEqual(result.afterRemoval);
  expect(result.afterUndo.sources).toHaveLength(1);
  expect(result.afterUndo.sources[0].bookmarks).toEqual([2]);
  expect(result.afterUndo.annotations).toHaveLength(1);
  expect(result.afterUndo.notebooks[0].notes).toBe("Keep these notes");
});

test("a failed remote revocation retains the source and its notes", async ({
  page,
}) => {
  await page.route("**/api/agent/sources/revoke", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Revocation service unavailable" },
    }),
  );
  await page.goto("/app");
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
  const remove = page.getByRole("button", {
    name: "Remove Designing for human attention.pdf",
    exact: true,
  });
  await remove.click();
  await expect(page.getByRole("alert")).toContainText(
    "agent access could not be revoked",
  );
  await expect(remove).toBeVisible();
  await page.reload();
  await expect(remove).toBeVisible();
});

test("pagehide flushes the pending reader position before its debounce expires", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
  await openReaderTools(page);
  await page.clock.install();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const zoom = await page.evaluate(async () => {
    window.dispatchEvent(new Event("pagehide"));
    const modulePath = "/src/lib/storage.ts";
    const { storage } = (await import(
      modulePath
    )) as typeof import("../../src/lib/storage");
    return (await storage.read()).sources[0].readingState?.zoom;
  });
  expect(zoom).toBe(110);
});

test("local removal failure reports revoked access and rolls back preserved notes", async ({
  page,
}) => {
  await page.route("**/api/agent/sources/revoke", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.goto("/app");
  await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
  await page.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (this.name === "sources") {
        IDBObjectStore.prototype.delete = remove;
        throw new DOMException("Fixture storage failure", "UnknownError");
      }
      return remove.call(this, key);
    };
  });
  const remove = page.getByRole("button", {
    name: "Remove Designing for human attention.pdf",
    exact: true,
  });
  await remove.click();
  await expect(page.getByRole("alert")).toContainText(
    "Agent access was revoked, but browser storage could not remove the source",
  );
  await expect(remove).toBeVisible();
  await page.reload();
  await expect(remove).toBeVisible();
});
