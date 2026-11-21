import { test } from "@playwright/test";
import { liveResearchJourney } from "./live-research-journey";

test("live Nemotron automatic team researches selected sources through Research", async ({
  browser,
}) => {
  test.skip(
    process.env.NEMODOC_MML_RESEARCH_LIVE !== "1",
    "Explicitly opt in to provider charges and transmission of selected source excerpts.",
  );
  test.setTimeout(900000);
  await liveResearchJourney(browser, true);
});
