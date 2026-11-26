import { defineConfig } from "@playwright/test";

if (process.env.NEMODOC_RESEARCH_USE_CASES_LIVE !== "1")
  throw new Error(
    "Set NEMODOC_RESEARCH_USE_CASES_LIVE=1 to authorize the live model and web research checks.",
  );

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /-use-cases?-live\.spec\.ts$/,
  timeout: 600_000,
  expect: { timeout: 20_000 },
  workers: 1,
  outputDir: "output/live-research-results",
  reporter: "list",
  use: {
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
});
