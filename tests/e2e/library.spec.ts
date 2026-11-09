import { test, expect } from "./fixtures";

test("library retry reopens browser storage after a failed connection", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const open = indexedDB.open;
    indexedDB.open = function (name, version) {
      indexedDB.open = open;
      const request = open.call(this, name, version);
      request.addEventListener("upgradeneeded", () => {
        request.transaction?.abort();
      });
      return request;
    };
  });
  await page.goto("/notebooks");
  await expect(page.getByRole("alert")).toContainText(
    "Could not load your notebooks",
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("region", { name: "Notebook library" }),
  ).toContainText("No notebooks yet.");
});

test("library searches, sorts, creates and reopens persisted notebooks", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: "Sample notebook" }),
  ).toBeVisible();
  for (const [title, description] of [
    ["Algebra", "Vector spaces"],
    ["Zoology", "Field observations"],
  ]) {
    await page.getByRole("button", { name: /^All notebooks/ }).click();
    await page
      .getByRole("dialog", { name: "Your notebooks" })
      .getByRole("button", { name: "New notebook" })
      .click();
    await page.getByLabel("Notebook title").fill(title);
    await page.getByLabel(/Description/).fill(description);
    await page
      .getByRole("button", { name: "Create notebook", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("button", { name: /^All notebooks/ }).click();
  const library = page.getByRole("dialog", { name: "Your notebooks" });
  await expect(library.locator(".library-row strong")).toHaveText([
    "Algebra",
    "Sample notebook",
    "Zoology",
  ]);
  await library
    .getByRole("combobox", { name: "Sort notebooks" })
    .selectOption("newest");
  await expect(library.locator(".library-row strong").first()).toHaveText(
    "Zoology",
  );
  await library
    .getByRole("textbox", { name: "Find a notebook" })
    .fill("vector");
  await expect(library.locator(".library-row")).toHaveCount(1);
  await expect(library.locator(".library-row strong")).toHaveText("Algebra");
  await library
    .getByRole("textbox", { name: "Find a notebook" })
    .fill("no matching notebook");
  await expect(
    library.getByText("No notebooks match your search."),
  ).toBeVisible();
  await library.getByRole("button", { name: "Clear search" }).click();
  await expect(library.locator(".library-row")).toHaveCount(3);
  await page.screenshot({ path: "test-results/library-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(library).toBeVisible();
  expect(
    await library.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await page.screenshot({ path: "test-results/library-mobile.png" });
  await library.getByRole("button", { name: /Algebra/ }).click();
  await expect(library).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(
    page.getByRole("heading", { name: "Algebra", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Algebra", exact: true }),
  ).toBeVisible();
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "All notebooks", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "output/home-notebooks-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Create a notebook", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "output/home-notebooks-mobile.png" });
  await page.getByRole("link", { name: "All notebooks", exact: true }).click();
  await expect(page).toHaveURL(/\/notebooks$/);
  const listing = page.getByRole("region", {
    name: "Notebook library",
    exact: true,
  });
  await expect(listing).toBeVisible();
  await expect(listing.locator(".library-row")).toHaveCount(3);
  await expect(page.locator(".reader-stage")).toHaveCount(0);
  await expect(listing.locator('[aria-current="page"]')).toHaveCount(0);
  await page.screenshot({ path: "output/notebook-list-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: "output/notebook-list-desktop.png" });
  await listing.getByRole("button", { name: /Zoology/ }).click();
  await expect(
    page.getByRole("heading", { name: "Zoology", exact: true }),
  ).toBeVisible();
});

test("an empty library invites creation and cancellation never opens or seeds a notebook", async ({
  page,
}) => {
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/"))
      apiRequests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "All notebooks", exact: true }).click();
  await expect(page).toHaveURL(/\/notebooks$/);
  const listing = page.getByRole("region", {
    name: "Notebook library",
    exact: true,
  });
  await expect(listing).toContainText("No notebooks yet.");
  await expect(page.locator(".reader-stage, .workspace-header")).toHaveCount(0);
  await page.screenshot({ path: "output/notebook-list-empty.png" });
  await listing
    .getByRole("button", { name: "Create notebook", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Notebook title", exact: true })
    .fill("Unsubmitted draft");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(page).toHaveURL(/\/notebooks$/);
  await page.reload();
  await expect(listing).toContainText("No notebooks yet.");
  await expect(listing.locator(".library-row")).toHaveCount(0);
  expect(apiRequests).toEqual([]);
  await listing
    .getByRole("button", { name: "Create notebook", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Notebook title", exact: true }),
  ).toHaveValue("");
  await page
    .getByRole("textbox", { name: "Notebook title", exact: true })
    .fill("My first notebook");
  await page
    .getByRole("dialog", { name: "New notebook", exact: true })
    .getByRole("button", { name: "Create notebook", exact: true })
    .click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: "My first notebook", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^All notebooks/ }).click();
  const library = page.getByRole("dialog", {
    name: "Your notebooks",
    exact: true,
  });
  await expect(library.locator(".library-row")).toHaveCount(1);
  await expect(library).not.toContainText("Sample notebook");
});
test("legacy library links and trailing slashes use the standalone library", async ({
  page,
}) => {
  await page.goto("/app?library=1");
  await expect(page).toHaveURL(/\/notebooks$/);
  await expect(
    page.getByRole("region", { name: "Notebook library", exact: true }),
  ).toContainText("No notebooks yet.");
  await expect(page.locator(".reader-stage")).toHaveCount(0);
  await page.goto("/notebooks/");
  await expect(
    page.getByRole("heading", { name: "All notebooks", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".library-row")).toHaveCount(0);
  await expect(page.locator(".reader-stage")).toHaveCount(0);
});
