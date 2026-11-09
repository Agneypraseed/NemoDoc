import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { devNull } from "node:os";
import { modelEnvironment } from "./server/model-environment.ts";

const defaultModel = modelEnvironment({});
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5173",
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
  },
  webServer: [
    {
      command: "npx tsx server/index.ts",
      port: 3001,
      reuseExistingServer: false,
      env: {
        HOST: "127.0.0.1",
        PORT: "3001",
        DOTENV_CONFIG_PATH: devNull,
        NEMODOC_DATA_DIR: `output/e2e-server/${randomUUID()}`,
        DATABASE_URL: "",
        AGENT_READ_DATABASE_URL: "",
        NEBIUS_API_KEY: "",
        NVIDIA_API_KEY: "",
        NVIDIA_BASE_URL: defaultModel.baseUrl,
        NVIDIA_MODEL: defaultModel.model,
      },
      timeout: 120000,
    },
    {
      command:
        "node scripts/prepare-pdf-assets.mjs && npx vite --host 127.0.0.1",
      port: 5173,
      reuseExistingServer: false,
      timeout: 120000,
    },
  ],
});
