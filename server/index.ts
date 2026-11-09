import "dotenv/config";
import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { createApp } from "./app.ts";
import { modelEnvironment } from "./model-environment.ts";
const dataDirectory = process.env.NEMODOC_DATA_DIR || "data";

const app = createApp(modelEnvironment(process.env), fetch, {
  settingsFile: path.resolve(dataDirectory, "settings.json"),
  agentFile: path.resolve(dataDirectory, "agent.json"),
  workspaceFile: path.resolve(dataDirectory, "workspace.json"),
  databaseUrl: process.env.DATABASE_URL,
  readDatabaseUrl: process.env.AGENT_READ_DATABASE_URL,
  startWorkspaceWorker: true,
  traceSpoolFile: path.resolve(dataDirectory, "agent-traces.jsonl"),
});
if (existsSync("dist/index.html")) {
  app.use(express.static(path.resolve("dist")));
  app.get("/{*splat}", (_req, res) =>
    res.sendFile(path.resolve("dist/index.html")),
  );
}
const port = Number(process.env.PORT ?? 3001);
await app.locals.workspace.ready;
app.listen(port, process.env.HOST || "127.0.0.1", (error) => {
  if (error) throw error;
  console.log(`NemoDoc API ready at http://127.0.0.1:${port}`);
});
