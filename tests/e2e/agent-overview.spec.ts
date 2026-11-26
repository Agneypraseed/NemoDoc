import { test, expect } from "./fixtures";

test("open activity inspection follows a run to its terminal status", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const createdAt = Date.now();
  const traceId = "harbor-watch";
  let finished = false;
  const base = {
    notebookId: "welcome",
    traceId,
    name: "Harbor watch",
    createdAt,
  };
  await page.route("**/api/agent/workspace/welcome/dashboard?*", (route) =>
    route.fulfill({
      json: {
        notebookId: "welcome",
        since: createdAt - 86_400_000,
        until: Date.now(),
        generatedAt: Date.now(),
        persistence: "degraded",
        truncated: false,
        traces: [
          {
            ...base,
            status: finished ? "failed" : "running",
            kind: "task",
            models: [],
            toolCalls: 0,
            citationChecksPassed: 0,
            citationChecksFailed: 0,
          },
        ],
      },
    }),
  );
  await page.route(`**/traces/${traceId}`, (route) =>
    route.fulfill({
      json: {
        ...base,
        status: finished ? "failed" : "running",
        durationMs: finished ? 3400 : 500,
        runner: "personal_agent",
        metadata: {},
        persistence: "degraded",
        error: finished ? "Bulletin unavailable" : undefined,
        spans: [
          {
            spanId: "reading",
            kind: "tool",
            name: "Read revision",
            status: finished ? "failed" : "running",
            startedAt: createdAt,
            durationMs: finished ? 3400 : undefined,
            attributes: {},
          },
        ],
      },
    }),
  );
  await page.route(`**/traces/${traceId}/events?*`, (route) => {
    const after = Number(
      new URL(route.request().url()).searchParams.get("after"),
    );
    const events = (
      finished
        ? [
            "trace.started",
            ...Array<string>(99).fill("stage.changed"),
            "trace.finished",
          ]
        : ["trace.started"]
    )
      .map((type, i) => ({
        ...base,
        sequence: i + 1,
        eventId: String(i + 1),
        at: createdAt + i,
        type,
        payload: {},
      }))
      .filter((event) => event.sequence > after);
    return route.fulfill({
      json: {
        events,
        nextCursor: events.at(-1)?.sequence ?? after,
        hasMore: false,
        persistence: "degraded",
      },
    });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Inspect Harbor watch" }).click();
  const inspection = page.getByRole("region", { name: "Selected activity" });
  const statusLine = inspection.locator(":scope > p").first();
  await expect(statusLine).toHaveText("Running · <1s");
  await inspection.getByText("Technical trace", { exact: true }).click();
  await expect(
    inspection.getByText("Recorded events · 1", { exact: true }),
  ).toBeVisible();
  finished = true;
  await expect(statusLine).toHaveText("Failed · 3s", { timeout: 7000 });
  await expect(
    inspection.getByText("Bulletin unavailable", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    inspection.locator(".dashboard-span-list summary"),
  ).toContainText("Failed · 3s");
  await inspection.getByText("Recorded events · 100+", { exact: true }).click();
  await expect(inspection.getByText(/101 · trace\.finished/)).toHaveCount(0);
  await inspection.getByRole("button", { name: "Load more events" }).click();
  await expect(inspection.getByText(/101 · trace\.finished/)).toBeVisible();
});

test("research is the default and activity stays in Dashboard without inference", async ({
  page,
}) => {
  let inferenceCalls = 0;
  let activityDeleted = false;
  let deletionCalls = 0;
  await page.route("**/api/agent/workspace/traces/clear", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      notebookId: "welcome",
      confirm: true,
    });
    deletionCalls++;
    activityDeleted = true;
    await route.fulfill({ json: { ok: true, deleted: 2 } });
  });
  await page.route("**/chat/completions", async (route) => {
    inferenceCalls++;
    await route.abort();
  });
  await page.route("**/api/agent/workspace/*/dashboard?*", (route) => {
    const now = Date.now();
    return route.fulfill({
      json: {
        notebookId: "fixture",
        since: now - 86400000,
        until: now,
        generatedAt: now,
        persistence: "local",
        truncated: false,
        traces: activityDeleted
          ? []
          : [
              {
                traceId: "research-1",
                name: "Definitions research",
                status: "completed",
                createdAt: now,
                kind: "research",
                models: [],
                toolCalls: 0,
                citationChecksPassed: 0,
                citationChecksFailed: 0,
              },
              {
                traceId: "task-1",
                name: "Morning revision",
                status: "queued",
                createdAt: now,
                kind: "task",
                models: [],
                toolCalls: 0,
                citationChecksPassed: 0,
                citationChecksFailed: 0,
              },
            ],
      },
    });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "What would you like to research?",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("Task type", { exact: true })).toHaveCount(0);
  await page.getByText("More", { exact: true }).click();
  await page
    .getByRole("button", { name: "Tasks & schedules", exact: true })
    .click();
  await expect(page.getByRole("form", { name: "New agent task" })).toBeHidden();
  await expect(
    page.getByRole("button", { name: "New scheduled task", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "New scheduled task", exact: true })
    .click();
  await expect(page.getByLabel("Repeat", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Task activity" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await expect(page.getByLabel("Task type", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  const dashboard = page.getByRole("region", {
    name: "Agent dashboard",
    exact: true,
  });
  await expect(
    dashboard.getByRole("button", {
      name: "Inspect Definitions research",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dashboard.getByRole("button", {
      name: "Inspect Morning revision",
      exact: true,
    }),
  ).toBeVisible();
  await dashboard.getByLabel("Status", { exact: true }).selectOption("queued");
  await expect(
    dashboard.getByRole("button", {
      name: "Inspect Morning revision",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dashboard.getByRole("button", {
      name: "Inspect Definitions research",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(inferenceCalls).toBe(0);
  await dashboard.getByText("Activity retention", { exact: true }).click();
  await dashboard
    .getByRole("button", { name: "Delete activity…", exact: true })
    .click();
  await dashboard.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(deletionCalls).toBe(0);
  await dashboard
    .getByRole("button", { name: "Delete activity…", exact: true })
    .click();
  await dashboard
    .getByRole("button", { name: "Delete all notebook activity", exact: true })
    .click();
  await expect(
    dashboard
      .getByRole("status")
      .filter({ hasText: "Notebook activity deleted." }),
  ).toHaveText("Notebook activity deleted.");
  await expect(
    dashboard.getByRole("button", { name: /^Inspect / }),
  ).toHaveCount(0);
  expect(deletionCalls).toBe(1);
  expect(inferenceCalls).toBe(0);
});
