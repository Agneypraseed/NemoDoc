import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

export const localModel = "nemotron-private-fixture:latest";
export const privateFact = "The synthetic orchard has 37 rain gauges.";
export async function serveLoopback(app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return { server, port, url: `http://127.0.0.1:${port}` };
}
export async function closeLoopback(server: Server) {
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
}
export async function privateOllamaFixture() {
  const runtime = express();
  const observed: { path: string; body: unknown; authorization?: string }[] =
    [];
  const behavior = { remote: false, redirect: false };
  runtime.use(express.json(), (req, _res, next) => {
    observed.push({
      path: req.path,
      body: req.body,
      authorization: req.get("authorization"),
    });
    next();
  });
  const details = { format: "gguf" };
  runtime.get("/api/tags", (_req, res) =>
    res.json({
      models: [
        { name: localModel, size: 200, details },
        {
          name: "nemotron-cloud:latest",
          size: 200,
          details,
          remote_host: "https://example.invalid",
        },
      ],
    }),
  );
  runtime.post("/api/show", (_req, res) =>
    res.json({
      details,
      capabilities: ["completion"],
      model_info: { "general.architecture": "nemotron" },
      ...(behavior.remote ? { remote_host: "https://example.invalid" } : {}),
    }),
  );
  runtime.post("/api/chat", (_req, res) =>
    behavior.redirect
      ? res.redirect(307, "/other-service")
      : res.json({
          done: true,
          message: {
            content:
              "<think>private reasoning</think>The synthetic orchard has 37 rain gauges [1].",
          },
        }),
  );
  return { ...(await serveLoopback(runtime)), observed, behavior };
}
