import { expect, test } from "@playwright/test";
import type { AgentRun } from "../../src/agent-types.ts";
import { citationReferences } from "../../src/lib/citations.ts";
import { inspectLiveResult, withLiveResearchApp } from "./live-use-case-app";
import {
  prepareLiveNotebook,
  saveLiveNotebookReport,
  startLiveNotebookTask,
} from "./live-notebook-task";

// The assertions tie each claim to the original PDF page that contains its inputs.
function expectCitedClaim(run: AgentRun, claim: RegExp, page: number) {
  const supported = run.answer
    .split(/\n/)
    .some(
      (line) =>
        claim.test(line) &&
        citationReferences(line, run.citations).some(
          (id) =>
            run.citations.find((source) => source.id === id)?.page === page,
        ),
    );
  expect(
    supported,
    `A claim matching ${claim} must cite PDF page ${page}`,
  ).toBe(true);
}

const scenarios = [
  {
    title: "Market intelligence: compare first-year offers",
    name: "synthetic-pricing-quotes.pdf",
    pages: [
      "Synthetic pricing packet. Northstar quoted USD 10 per seat per month and a one-time onboarding fee of USD 600. The quote covers 100 seats over 12 months, before taxes, with no discounts.",
      "Synthetic pricing packet. Harbor quoted USD 12 per seat per month with no onboarding fee. The quote covers 100 seats over 12 months, before taxes, with no discounts.",
    ],
    prompt:
      "Compare the two synthetic software quotes for 100 seats over 12 months. Give each vendor's complete first-year cost including onboarding on a separate line with its source. In a decision sentence, name the cheaper vendor and state its first-year dollar advantage. Limit the conclusion to these offers.",
    check(run: AgentRun) {
      expectCitedClaim(run, /Northstar.*12[\s,]?600/i, 1);
      expectCitedClaim(run, /Harbor.*14[\s,]?400/i, 2);
      const comparison = run.answer
        .split(/\n/)
        .find(
          (line) =>
            /Northstar/i.test(line) &&
            /(?:cheap|low|advantage|sav|less|difference)/i.test(line) &&
            /1[\s,]?800/.test(line),
        );
      expect(
        comparison,
        "Northstar's first-year dollar advantage is USD 1,800",
      ).toBeTruthy();
    },
  },
  {
    title: "Due diligence: reconcile restoration and audit claims",
    name: "synthetic-ledger-diligence.pdf",
    pages: [
      "Synthetic Ledger vendor sales brief. Our estimated restoration target is four hours after a Ledger service disruption. The sales team describes SOC 2 Type II as planned. Sales material is informational and is not incorporated into the service agreement.",
      "Synthetic Ledger executed service schedule. Ledger, the supplier, must restore service for Cedar Retail, the customer, within twelve hours of a Ledger service disruption. The evidence register marks the request for an independent SOC 2 Type II report as pending. No auditor report is included. It is unknown whether an auditor has already issued one.",
    ],
    prompt:
      "Reconcile the Ledger sales brief and signed service schedule. Give the advertised target on one cited line. On a second cited line state who must restore service for whom under the signed schedule and by when. Name both parties. State whether the packet substantiates an independent SOC 2 Type II audit, what can be concluded about issuance, and what procurement should request.",
    check(run: AgentRun) {
      expectCitedClaim(run, /(?:four|4)[-\s]*(?:hours?|hrs?|h\b)/i, 1);
      expectCitedClaim(run, /(?:twelve|12)[-\s]*(?:hours?|hrs?|h\b)/i, 2);
      expectCitedClaim(
        run,
        /Ledger\b.{0,90}\b(?:must|shall|will|agrees?|undertakes?|owes?|commits?|is (?:contractually )?(?:bound|obligated|required|responsible)).{0,100}\b(?:restor|recover)\w*.{0,120}\bCedar Retail\b/i,
        2,
      );
      // Check the entire output, including recommendations and takeaways that
      // can contradict a correctly quoted contract in the comparison itself.
      const wording = run.answer.replace(/[*_`]/g, "").replace(/\s+/g, " ");
      expect(wording).not.toMatch(
        /\b(?:binds?|obligates?|commits?) (?:the )?(?:buyer|customer|Cedar Retail)\b.{0,50}\b(?:restor\w*|commitment|hours?)\b/i,
      );
      expect(wording).not.toMatch(
        /\b(?:buyer|customer|Cedar Retail)\b(?:[, (]+(?:the )?(?:buyer|customer|Cedar Retail)[() ,]*)?\s+(?:must|shall|will|owes?|commits?|is (?:contractually )?(?:bound|obligated|required|responsible))\s+(?:(?:to|for)\s+)?(?:restor|recover)\w*/i,
      );
      expectCitedClaim(
        run,
        /pending|no (?:issued|independent|audit|report)|absen|missing|not (?:provided|included|substantiat|issued|verif)/i,
        2,
      );
      expect(run.answer).toMatch(
        /(?:request|obtain|ask for|require)[^\n]*(?:report|auditor)/i,
      );
      expect(run.answer).toMatch(
        /unknown|unclear|cannot (?:establish|determine|conclude|confirm)|does not (?:establish|say|state|indicate)|no (?:evidence|information) (?:about|as to|of|on) (?:whether|issuance)|whether.{0,100}(?:undetermined|unconfirmed|unverified)/i,
      );
    },
  },
];

for (const scenario of scenarios) {
  test(scenario.title, async ({ browser }) => {
    test.skip(
      process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1",
      "Explicitly opt in to live Nebius model calls.",
    );
    test.setTimeout(600000);
    await withLiveResearchApp(browser, async ({ page, api, directory }) => {
      await prepareLiveNotebook(page, api, scenario.title, [scenario]);
      const taskId = await startLiveNotebookTask(page, api, {
        title: scenario.title,
        prompt: scenario.prompt,
        instructions:
          "Read both pages of the selected synthetic packet. Cite the relevant original page beside each claim. Finish with the requested comparison and its evidence limits.",
      });
      const run = await inspectLiveResult(page, api, taskId, scenario.title);
      scenario.check(run);
      await saveLiveNotebookReport(page, run, directory);
      const evidence = run.citations.find(
        (c) =>
          c.page === 2 &&
          citationReferences(run.answer, run.citations).includes(c.id),
      );
      expect(evidence?.sourceName).toBe(scenario.name);
      await page
        .getByRole("button", {
          name: `[${evidence!.id}] ${scenario.name} · p. 2`,
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("textbox", { name: "Page number", exact: true }),
      ).toHaveValue("2");
    });
  });
}
