import { defineConfig } from "@playwright/test";
import { modelEnvironment } from "./server/model-environment.ts";

if (!process.env.NEMODOC_VERIFY_DATA_DIR)
  throw new Error("Run npm run verify:agents to create isolated storage.");
const defaultModel = modelEnvironment({});
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: [
    "agent-overview.spec.ts",
    "notebook-graph.spec.ts",
    "answer-editing.spec.ts",
    "learning-progress.spec.ts",
    "product-workspace.spec.ts",
    "agent-connections.spec.ts",
    "mcp-research.spec.ts",
    "private-assistant.spec.ts",
    "agent-orchestration.spec.ts",
    "search-connections.spec.ts",
    "research-team.spec.ts",
    "research-team-live.spec.ts",
    "long-chat-live.spec.ts",
    "autonomous-tools.spec.ts",
    "agent.spec.ts",
    "home.spec.ts",
    "library.spec.ts",
  ],
  timeout: 45000,
  workers: 1,
  outputDir: "output/verification/results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "output/verification/report", open: "never" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:4179",
    viewport: { width: 1440, height: 1000 },
    trace: "on",
    video: "on",
    screenshot: "only-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
  },
  webServer: {
    command: "npx tsx server/index.ts",
    url: "http://127.0.0.1:4179",
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      HOST: "127.0.0.1",
      PORT: "4179",
      DOTENV_CONFIG_PATH: process.env.DOTENV_CONFIG_PATH ?? "/dev/null",
      NEMODOC_DATA_DIR: process.env.NEMODOC_VERIFY_DATA_DIR,
      NEBIUS_API_KEY: "",
      NVIDIA_API_KEY: "",
      NVIDIA_BASE_URL: defaultModel.baseUrl,
      NVIDIA_MODEL: defaultModel.model,
      DATABASE_URL: "",
      AGENT_READ_DATABASE_URL: "",
    },
  },
});
