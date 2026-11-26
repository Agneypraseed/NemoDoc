import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { citationIssues, citationReferences } from "../../src/lib/citations.ts";
import { inspectLiveResult, withLiveResearchApp } from "./live-use-case-app";

const launchDate =
  /(?:Dec(?:ember)?\.?\s+25(?:th)?[,]?\s+2021|25(?:th)?\s+Dec(?:ember)?\.?[,]?\s+2021|2021-12-25)/i;
const cases = [
  {
    title: "Web research — verify Webb's launch",
    prompt:
      "A museum needs one accurate sentence for a label. Find an official NASA page about the completed launch of the James Webb Space Telescope. Read it and identify the launch date, vehicle and launch location. Cite the evidence next to the sentence.",
    sources: [
      {
        domain: "nasa.gov",
        facts: [launchDate, /Ariane[ -]5/i, /French Guiana/i],
      },
    ],
  },
  {
    title: "Source discovery — find two Jupiter mission sources",
    prompt:
      "Find two primary sources for a teacher comparing missions to Jupiter's icy moons: NASA's Europa Clipper mission overview and ESA's Juice mission overview or factsheet. Discover and read one page from each agency. Give an annotated source list with two entries, each naming the agency, the mission and its target moon or moons, with a numeric citation to the corresponding extracted page.",
    sources: [
      { domain: "nasa.gov", facts: [/Europa/i] },
      { domain: "esa.int", facts: [/Ganymede/i, /Callisto/i, /Europa/i] },
    ],
    // ESA's archived trajectory described a pre-launch October 2029 arrival.
    // It can be mentioned as historical, but cannot establish today's itinerary.
    supersededForecast: /(?:October|Oct\.?)\s+2029/i,
  },
];

for (const scenario of cases) {
  test(scenario.title, async ({ browser }) => {
    test.skip(
      process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1",
      "Opt in to live Nemotron inference and the saved web search provider.",
    );
    test.setTimeout(420000);
    await withLiveResearchApp(
      browser,
      async ({ api, page, directory }) => {
        await page.goto(api + "/app");
        await expect(page.locator('[data-page="1"] canvas')).toBeVisible({
          timeout: 60000,
        });
        await page.getByRole("button", { name: "Agent", exact: true }).click();
        await page
          .getByRole("button", { name: "Expand Agent to full screen" })
          .click();
        const form = page.getByRole("form", { name: "New agent task" });
        await form
          .getByRole("button", { name: "One agent", exact: true })
          .click();
        await form
          .getByLabel("Allow public web search and page reading")
          .check();
        await form
          .getByLabel("What should I do?", { exact: true })
          .fill(scenario.prompt);
        await form.getByText("Task settings", { exact: true }).click();
        await form
          .getByLabel("Task name", { exact: true })
          .fill(scenario.title);
        const queued = page.waitForResponse(
          (response) =>
            response.url() === api + "/api/agent/task" &&
            response.request().method() === "POST",
        );
        await form
          .getByRole("button", { name: "Start research", exact: true })
          .click();
        const response = await queued;
        expect(response.ok()).toBe(true);
        const task = await response.json();
        const run = await inspectLiveResult(page, api, task.id, scenario.title);
        expect(citationIssues(run.answer, run.citations)).toEqual([]);
        const ids = citationReferences(run.answer, run.citations);
        const paragraphs = run.answer.split(/\n\s*\n/);
        if (scenario.supersededForecast) {
          for (const paragraph of paragraphs.filter((p) =>
            scenario.supersededForecast!.test(p),
          )) {
            expect(paragraph).toMatch(
              /historical|outdated|original|older|superseded|previous|pre-launch|archived|at the time/i,
            );
          }
        }
        const citations = run.citations.filter(
          (c) => ids.includes(c.id) && c.kind === "web",
        );
        const timeline = page.getByRole("region", {
          name: "Agent work timeline",
        });
        await expect(
          timeline.locator('[data-action="search_web"].is-completed').first(),
        ).toBeVisible();
        await expect(
          timeline.locator('[data-action="read_web"].is-completed').first(),
        ).toBeVisible();
        const result = page.locator(".agent-result").filter({
          has: page.getByRole("heading", { name: scenario.title, exact: true }),
        });
        for (const source of scenario.sources) {
          const citation = citations.find((c) => {
            const host = c.url && new URL(c.url).hostname;
            return (
              host &&
              (host === source.domain || host.endsWith("." + source.domain)) &&
              source.facts.every((fact) => fact.test(c.text))
            );
          });
          expect(
            citation,
            "Cited page must contain the expected " +
              source.domain +
              " evidence",
          ).toBeDefined();
          const detail = result.locator("details").filter({
            has: page.locator("summary").filter({
              hasText: "[" + citation!.id + "] " + citation!.sourceName,
            }),
          });
          await detail.locator("summary").first().click();
          await expect(
            detail.getByRole("link", { name: "Open cited page" }),
          ).toHaveAttribute("href", citation!.url!);
          for (const fact of source.facts) {
            await expect(detail.locator("pre")).toContainText(fact);
            expect(
              paragraphs.some(
                (p) =>
                  fact.test(p) &&
                  citationReferences(p, run.citations).includes(citation!.id),
              ),
              "A paragraph making the claim must cite its supporting " +
                source.domain +
                " page.",
            ).toBe(true);
          }
        }
        await result
          .getByRole("button", { name: "Save report to Notes" })
          .click();
        await expect(
          result.getByRole("button", { name: "Saved to Notes" }),
        ).toBeDisabled();
        const download = page.waitForEvent("download");
        await result.getByRole("button", { name: "Download report" }).click();
        const file = path.join(directory, "report.md");
        await (await download).saveAs(file);
        const report = readFileSync(file, "utf8");
        for (const cited of citations) expect(report).toContain(cited.url!);
        console.log(
          scenario.title,
          run.id,
          run.connection.model,
          run.calls,
          "model calls",
          citations.map((c) => c.url),
          file,
        );
      },
      {
        webConnectionFile:
          process.env.NEMODOC_LIVE_WEB_CONNECTION_FILE ||
          "data/workspace.json.web-connection.json",
      },
    );
  });
}
