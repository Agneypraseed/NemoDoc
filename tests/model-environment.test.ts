import assert from "node:assert/strict";
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { modelEnvironment } from "../server/model-environment.ts";
import { SettingsStore } from "../server/settings.ts";

test("provider defaults keep NVIDIA and Nebius credentials with their own endpoints", () => {
  const env = {
    NVIDIA_API_KEY: "nvidia-test-key",
    NVIDIA_BASE_URL: "https://nvidia.example/v1",
    NVIDIA_MODEL: "nvidia/test-nemotron",
    NEBIUS_API_KEY: "",
    NEBIUS_BASE_URL: "https://nebius.example/v1",
    NEBIUS_MODEL: "nvidia/nebius-test-nemotron",
  };
  assert.deepEqual(modelEnvironment(env), {
    apiKey: env.NVIDIA_API_KEY,
    baseUrl: env.NVIDIA_BASE_URL,
    model: env.NVIDIA_MODEL,
  });
  assert.deepEqual(
    modelEnvironment({ ...env, NEBIUS_API_KEY: "nebius-test-key" }),
    {
      apiKey: "nebius-test-key",
      baseUrl: env.NEBIUS_BASE_URL,
      model: env.NEBIUS_MODEL,
    },
  );
});

test("saved settings without a key inherit it only on the configured origin", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "nemodoc-model-env-"));
  const file = path.join(directory, "settings.json");
  t.after(() => {
    rmSync(file, { force: true });
    rmdirSync(directory);
  });
  const config = modelEnvironment({ NVIDIA_API_KEY: "test-key" });
  const saved = new SettingsStore(config).public();

  writeFileSync(file, JSON.stringify(saved));
  assert.equal(new SettingsStore(config, file).value.apiKey, config.apiKey);

  writeFileSync(
    file,
    JSON.stringify({ ...saved, baseUrl: "https://different.example/v1" }),
  );
  const restored = new SettingsStore(config, file).value;
  assert.equal(restored.baseUrl, "https://different.example/v1");
  assert.equal(restored.apiKey, "");
});
