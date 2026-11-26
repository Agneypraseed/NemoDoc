import type { Express, Request, Response } from "express";
import { McpResearchRegistry } from "./registry.ts";
import { McpHttpError } from "./network.ts";

export function registerMcp(app: Express, registry: McpResearchRegistry) {
  app.locals.mcp = registry;
  registry.onChange = () => app.locals.agent?.recheckMcpPermissions?.();
  app.use("/api/mcp", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  const route =
    (fn: (req: Request) => unknown) => (req: Request, res: Response) => {
      void Promise.resolve()
        .then(() => fn(req))
        .then((value) => res.json(value))
        .catch((error) => {
          const text = error instanceof Error ? error.message : "";
          const message =
            /^(MCP |The MCP |This MCP |Hugging Face |Use a public |Put credentials |Enter the token |Select |Remove a connection |arXiv uses |Save the OAuth |Test the connection |Built-in |Sign in to |Configure |OAuth sign-in expired)/.test(
              text,
            )
              ? text
              : "Check the MCP connection settings and try again.";
          res
            .status(error instanceof McpHttpError ? error.status : 400)
            .json({ error: message });
        });
    };
  const base = "/api/mcp/connections";
  app.get(
    base,
    route(() => ({ connections: registry.list() })),
  );
  app.post(
    base,
    route((req) => registry.save(req.body)),
  );
  app.post(
    base + "/:id/test",
    route((req) => registry.test(String(req.params.id))),
  );
  app.post(
    base + "/:id/tools",
    route((req) => registry.permit(String(req.params.id), req.body?.toolNames)),
  );
  app.delete(
    base + "/:id",
    route((req) => {
      registry.remove(String(req.params.id));
      return { ok: true };
    }),
  );
  app.post(
    base + "/:id/oauth",
    route((req) =>
      registry.beginOAuth(
        String(req.params.id),
        new URL(
          "/api/mcp/oauth/callback",
          req.protocol + "://" + req.get("host"),
        ).href,
      ),
    ),
  );
  app.get("/api/mcp/oauth/callback", async (req, res) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      if (
        typeof req.query.state !== "string" ||
        typeof req.query.code !== "string"
      )
        throw new Error();
      await registry.finishOAuth(
        req.query.state,
        req.query.code,
        typeof req.query.iss === "string" ? req.query.iss : undefined,
      );
      res
        .type("text/plain")
        .send(
          "MCP sign-in complete. Return to NemoDoc and test the connection.",
        );
    } catch {
      res
        .status(400)
        .type("text/plain")
        .send(
          "MCP sign-in could not be completed. Return to NemoDoc and start sign-in again.",
        );
    }
  });
}
