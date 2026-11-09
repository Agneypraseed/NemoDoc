import type { Config } from "./app.ts";

export function modelEnvironment(env: NodeJS.ProcessEnv): Config {
  if (env.NEBIUS_API_KEY) {
    return {
      apiKey: env.NEBIUS_API_KEY,
      baseUrl: env.NEBIUS_BASE_URL || "https://api.tokenfactory.nebius.com/v1",
      model: env.NEBIUS_MODEL || "nvidia/Nemotron-3_5-Lightning",
    };
  }
  return {
    apiKey: env.NVIDIA_API_KEY || "",
    baseUrl: env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1",
    model: env.NVIDIA_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
  };
}
