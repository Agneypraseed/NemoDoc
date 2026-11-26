import {
  Client,
  StreamableHTTPClientTransport,
  auth,
  type OAuthClientProvider,
} from "@modelcontextprotocol/client";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { z } from "zod";
import { Validator, type Schema } from "@cfworker/json-schema";
import {
  mcpGrantSchema,
  mcpToolName,
  type McpGrant,
  type McpPublicConnection,
  type McpResearchResult,
  type McpScopedTool,
  type McpTool,
} from "../../src/mcp-types.ts";
import { arxivEndpoint, withArxiv } from "./arxiv.ts";
import { customEvidence } from "./custom-evidence.ts";
import { hfTools, hubCall, hubEndpoint } from "./huggingface.ts";
import { McpHttpError, mcpFetch, requirePublicHttps } from "./network.ts";

type ClientInfo = Parameters<
  NonNullable<OAuthClientProvider["saveClientInformation"]>
>[0];
type Tokens = Parameters<OAuthClientProvider["saveTokens"]>[0];
type Discovery = Parameters<
  NonNullable<OAuthClientProvider["saveDiscoveryState"]>
>[0];
interface Stored extends Omit<McpPublicConnection, "hasCredential"> {
  token?: string;
  signature?: string;
  oauth?: {
    tokens?: Tokens;
    client?: ClientInfo;
    discovery?: Discovery;
    redirect?: string;
  };
}
type Flow = {
  serverId: string;
  revision: string;
  state: string;
  verifier: string;
  redirect: string;
  expires: number;
  url?: string;
  discovery?: Discovery;
};
export const mcpConnectionInput = z
  .object({
    id: z.string().max(100).optional(),
    kind: z.enum(["arxiv", "huggingface", "custom"]).optional(),
    name: z.string().trim().min(1).max(100).optional(),
    endpoint: z.string().trim().max(2048).optional(),
    auth: z.enum(["none", "token", "oauth"]).optional(),
    token: z.string().trim().min(1).max(4096).optional(),
    clientId: z.string().trim().max(512).optional(),
  })
  .strict();
function builtin(id: "arxiv" | "huggingface"): Stored {
  return {
    id,
    name: id === "arxiv" ? "arXiv" : "Hugging Face",
    kind: id,
    endpoint: id === "arxiv" ? arxivEndpoint : hubEndpoint,
    auth: "none",
    tested: false,
    revision: randomUUID(),
    tools: [],
    permittedTools: [],
  };
}
function publicView(c: Stored): McpPublicConnection {
  return {
    id: c.id,
    kind: c.kind,
    name: c.name,
    endpoint: c.endpoint,
    auth: c.auth,
    clientId: c.clientId,
    tested: c.tested,
    revision: c.revision,
    tools: structuredClone(c.tools),
    permittedTools: [...c.permittedTools],
    hasCredential: !!(c.token || c.oauth?.tokens?.access_token),
  };
}
function signature(tools: unknown) {
  return createHash("sha256").update(JSON.stringify(tools)).digest("hex");
}

export class McpResearchRegistry {
  private records = new Map<string, Stored>();
  private flows = new Map<string, Flow>();
  onChange?: () => void;
  constructor(
    private filename?: string,
    private fetcher: typeof fetch = fetch,
  ) {
    for (const id of ["arxiv", "huggingface"] as const)
      this.records.set(id, builtin(id));
    if (filename && existsSync(filename)) {
      const saved = JSON.parse(readFileSync(filename, "utf8"));
      if (!Array.isArray(saved))
        throw new Error("Invalid saved MCP connections.");
      for (const record of saved as Stored[])
        this.records.set(record.id, record);
    }
  }
  private persist() {
    if (!this.filename) return;
    mkdirSync(path.dirname(this.filename), { recursive: true });
    writeFileSync(
      this.filename + ".tmp",
      JSON.stringify([...this.records.values()]),
      { mode: 0o600 },
    );
    renameSync(this.filename + ".tmp", this.filename);
  }
  private changed() {
    this.persist();
    this.onChange?.();
  }
  private record(id: string) {
    const value = this.records.get(id);
    if (!value) throw new Error("MCP connection no longer exists.");
    return value;
  }
  list() {
    return [...this.records.values()].map(publicView);
  }
  secrets() {
    return [...this.records.values()]
      .flatMap((v) => [
        v.token,
        v.oauth?.tokens?.access_token,
        v.oauth?.tokens?.refresh_token,
        v.oauth?.client?.client_secret,
      ])
      .filter((s): s is string => !!s);
  }
  save(input: unknown) {
    const data = mcpConnectionInput.parse(input);
    const previous = data.id ? this.record(data.id) : undefined;
    const kind = previous?.kind ?? data.kind ?? "custom";
    if ((data.kind && data.kind !== kind) || (!previous && kind !== "custom"))
      throw new Error("Select the existing built-in connection.");
    const id = previous?.id ?? randomUUID();
    if (!previous && this.records.size >= 22)
      throw new Error("Remove a connection before adding another.");
    const endpoint =
      kind === "arxiv"
        ? arxivEndpoint
        : kind === "huggingface"
          ? hubEndpoint
          : requirePublicHttps(data.endpoint ?? previous?.endpoint ?? "").href;
    if (kind !== "custom" && data.endpoint && data.endpoint !== endpoint)
      throw new Error("Built-in provider endpoints are fixed.");
    if (new URL(endpoint).search)
      throw new Error(
        "Put credentials in the token field, outside the endpoint URL.",
      );
    const mode = data.auth ?? previous?.auth ?? "none";
    if (kind === "arxiv" && mode !== "none")
      throw new Error("arXiv uses anonymous public access.");
    if (data.token && mode !== "token")
      throw new Error("Select bearer-token authentication.");
    const unchanged =
      endpoint === previous?.endpoint &&
      previous.auth === mode &&
      (!data.clientId || data.clientId === previous.clientId);
    const token =
      mode === "token"
        ? (data.token ?? (unchanged ? previous?.token : undefined))
        : undefined;
    if (mode === "token" && !token)
      throw new Error("Enter the token for this MCP endpoint.");
    const record: Stored = {
      id,
      kind,
      name: data.name ?? previous?.name ?? "Custom MCP server",
      endpoint,
      auth: mode,
      token,
      clientId:
        mode === "oauth"
          ? (data.clientId ?? (unchanged ? previous?.clientId : undefined))
          : undefined,
      oauth: mode === "oauth" && unchanged ? previous?.oauth : undefined,
      tested: false,
      revision: randomUUID(),
      tools: [],
      permittedTools: [],
    };
    this.records.set(id, record);
    this.changed();
    return publicView(record);
  }
  remove(id: string) {
    const c = this.record(id);
    if (c.kind === "custom") this.records.delete(id);
    else this.records.set(id, builtin(c.kind));
    this.changed();
  }
  permit(id: string, names: unknown) {
    const c = this.record(id);
    const chosen = [
      ...new Set(z.array(mcpToolName).max(40).parse(names)),
    ].sort();
    if (!c.tested || chosen.some((n) => !c.tools.some((t) => t.name === n)))
      throw new Error(
        "Test the connection and select its available research tools.",
      );
    if (
      JSON.stringify(chosen) !== JSON.stringify([...c.permittedTools].sort())
    ) {
      c.permittedTools = chosen;
      c.revision = randomUUID();
      this.changed();
    }
    return publicView(c);
  }
  private oauthProvider(c: Stored, flow?: Flow): OAuthClientProvider {
    const oauth = (c.oauth ??= {});
    const persist = () => {
      if (this.records.get(c.id) !== c)
        throw new Error("MCP connection changed.");
      this.persist();
    };
    const redirect = flow?.redirect ?? oauth.redirect;
    return {
      redirectUrl: redirect,
      clientMetadata: {
        client_name: "NemoDoc",
        redirect_uris: redirect ? [redirect] : [],
        token_endpoint_auth_method: "none",
      },
      state: () => {
        if (!flow) throw new Error("Sign in to this MCP connection.");
        return flow.state;
      },
      clientInformation: (ctx) => {
        if (c.clientId && !oauth.client && ctx) {
          oauth.client = { client_id: c.clientId, issuer: ctx.issuer };
          persist();
        }
        if (ctx && oauth.client?.issuer !== ctx.issuer) {
          if (c.clientId && oauth.client)
            throw new Error(
              "MCP authorization server changed. Save the connection again.",
            );
          return undefined;
        }
        return oauth.client;
      },
      saveClientInformation: (info) => {
        oauth.client = info;
        persist();
      },
      tokens: (ctx) =>
        !ctx || !oauth.tokens?.issuer || ctx.issuer === oauth.tokens.issuer
          ? oauth.tokens
          : undefined,
      saveTokens: (tokens) => {
        oauth.tokens = tokens;
        oauth.redirect = redirect;
        persist();
      },
      saveDiscoveryState: (s) => {
        if (flow) flow.discovery = s;
        else oauth.discovery = s;
      },
      discoveryState: () => flow?.discovery ?? oauth.discovery,
      saveCodeVerifier: (s) => {
        if (!flow) throw new Error("Sign in to this MCP connection.");
        flow.verifier = s;
      },
      codeVerifier: () => {
        if (!flow?.verifier) throw new Error("Start MCP sign-in again.");
        return flow.verifier;
      },
      redirectToAuthorization: async (url) => {
        if (!flow) throw new Error("Sign in to this MCP connection.");
        flow.url = requirePublicHttps(url.href).href;
      },
    };
  }
  async beginOAuth(id: string, redirect: string) {
    const c = this.record(id);
    if (c.auth !== "oauth")
      throw new Error("Save the OAuth authentication method first.");
    const local = URL.parse(redirect);
    if (
      !local ||
      !["127.0.0.1", "localhost", "[::1]"].includes(local.hostname) ||
      local.pathname !== "/api/mcp/oauth/callback" ||
      local.search ||
      local.hash
    )
      throw new Error("Invalid local OAuth callback.");
    const flow: Flow = {
      serverId: id,
      revision: c.revision,
      state: randomBytes(32).toString("base64url"),
      verifier: "",
      redirect,
      expires: Date.now() + 10 * 60_000,
    };
    for (const [key, value] of this.flows)
      if (value.expires < Date.now() || value.serverId === id)
        this.flows.delete(key);
    const status = await auth(this.oauthProvider(c, flow), {
      serverUrl: c.endpoint,
      fetchFn: mcpFetch(this.fetcher, AbortSignal.timeout(30_000)),
      forceReauthorization: true,
    });
    if (
      status !== "REDIRECT" ||
      !flow.url ||
      !flow.verifier ||
      this.record(id) !== c
    )
      throw new Error("The MCP server did not start an OAuth PKCE sign-in.");
    this.flows.set(flow.state, flow);
    return { authorizationUrl: flow.url };
  }
  async finishOAuth(state: string, code: string, iss?: string) {
    const flow = this.flows.get(state);
    this.flows.delete(state);
    if (!flow || flow.expires <= Date.now() || !code || code.length > 4096)
      throw new Error("OAuth sign-in expired. Start again.");
    const c = this.record(flow.serverId);
    if (flow.revision !== c.revision)
      throw new Error("MCP connection changed. Start sign-in again.");
    const status = await auth(this.oauthProvider(c, flow), {
      serverUrl: c.endpoint,
      authorizationCode: code,
      iss,
      fetchFn: mcpFetch(this.fetcher, AbortSignal.timeout(30_000)),
    });
    if (status !== "AUTHORIZED" || this.record(c.id) !== c)
      throw new Error("MCP sign-in could not be completed.");
    c.oauth!.discovery = flow.discovery;
    c.revision = randomUUID();
    c.tested = false;
    c.permittedTools = [];
    this.changed();
  }
  private async session<T>(
    c: Stored,
    signal: AbortSignal,
    work: (client: Client, network: typeof fetch) => Promise<T>,
  ) {
    let status = 0;
    const network = mcpFetch(this.fetcher, signal, (s) => (status = s));
    if (c.kind === "arxiv")
      return withArxiv(network, signal, (client) => work(client, network));
    if (c.auth === "oauth" && !c.oauth?.tokens)
      throw new Error("Sign in to the MCP server first.");
    const client = new Client({ name: "NemoDoc", version: "1" });
    const transport = new StreamableHTTPClientTransport(new URL(c.endpoint), {
      fetch: network,
      requestInit: {
        headers:
          c.auth === "token"
            ? { Authorization: "Bearer " + c.token }
            : undefined,
        redirect: "error",
      },
      authProvider: c.auth === "oauth" ? this.oauthProvider(c) : undefined,
      onInsufficientScope: "throw",
    });
    try {
      await client.connect(transport, { signal, timeout: 30_000 });
      return await work(client, network);
    } catch (error) {
      if ([401, 403, 429].includes(status)) throw new McpHttpError(status);
      throw error;
    } finally {
      try {
        if (transport.sessionId) await transport.terminateSession();
      } finally {
        await client.close();
      }
    }
  }
  private async catalog(c: Stored, client: Client, signal: AbortSignal) {
    const inventory = [];
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined, {
        signal,
        timeout: 30_000,
      });
      inventory.push(...page.tools);
      if (
        inventory.length > 200 ||
        cursors.size >= 20 ||
        (page.nextCursor && cursors.has(page.nextCursor))
      )
        throw new Error("MCP tool catalog exceeds the limit.");
      cursor = page.nextCursor;
      if (cursor) cursors.add(cursor);
    } while (cursor);
    if (c.kind === "huggingface") {
      const hub = inventory.find((t) => t.name === "hf_fs");
      if (!hub) return { tools: [], signature: signature([]) };
      return {
        tools: hfTools,
        signature: signature([hub.inputSchema, hub.annotations]),
      };
    }
    const tools: McpTool[] = inventory
      .filter(
        (t) =>
          t.annotations?.readOnlyHint === true &&
          t.annotations.destructiveHint !== true &&
          mcpToolName.safeParse(t.name).success,
      )
      .map((t) => ({
        name: t.name,
        description: (t.description ?? "").slice(0, 1500),
        inputSchema: t.inputSchema as McpTool["inputSchema"],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const wire = JSON.stringify(tools);
    if (
      tools.length > 40 ||
      Buffer.byteLength(wire) > 96_000 ||
      this.secrets().some((s) => wire.includes(s))
    )
      throw new Error("MCP server returned a sensitive or oversized catalog.");
    return { tools, signature: signature(tools) };
  }
  async test(id: string) {
    const c = this.record(id),
      revision = c.revision;
    let catalog;
    try {
      const signal = AbortSignal.timeout(35_000);
      catalog = await this.session(c, signal, (client) =>
        this.catalog(c, client, signal),
      );
      if (!catalog.tools.length)
        throw new Error("No supported read-only tools.");
    } catch (error) {
      if (this.records.get(id) === c && revision === c.revision) {
        c.tested = false;
        c.revision = randomUUID();
        this.changed();
      }
      if (error instanceof McpHttpError) throw error;
      throw new Error(
        "MCP connection test failed. Check the endpoint, credentials, and advertised read tools.",
      );
    }
    if (this.record(id) !== c || revision !== c.revision)
      throw new Error("MCP connection changed. Test again.");
    if (c.signature !== catalog.signature || !c.tested) {
      c.revision = randomUUID();
      c.permittedTools =
        c.kind === "custom" ? [] : catalog.tools.map((t) => t.name);
    }
    c.tested = true;
    c.signature = catalog.signature;
    c.tools = catalog.tools;
    this.changed();
    return publicView(c);
  }
  tools(grants: McpGrant[]): McpScopedTool[] {
    return z
      .array(mcpGrantSchema)
      .max(12)
      .parse(grants)
      .flatMap((g) => {
        const c = this.record(g.serverId);
        if (
          !c.tested ||
          g.revision !== c.revision ||
          g.toolNames.some((n) => !c.permittedTools.includes(n))
        )
          throw new Error(
            "MCP permissions changed. Approve the research tools again.",
          );
        return g.toolNames.map((n) => ({
          ...c.tools.find((t) => t.name === n)!,
          serverId: c.id,
          serverName: c.name,
          revision: c.revision,
        }));
      });
  }
  async call(
    grants: McpGrant[],
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<McpResearchResult> {
    const allowed = this.tools(grants).find(
      (t) => t.serverId === serverId && t.name === name,
    );
    if (!allowed)
      throw new Error("MCP tool is outside the task's approved scope.");
    if (Buffer.byteLength(JSON.stringify(args)) > 16_000)
      throw new Error("MCP tool arguments exceed the limit.");
    const c = this.record(serverId);
    if (
      c.kind === "huggingface" &&
      name === "read_model_card" &&
      "revision" in args
    )
      throw new Error(
        "Use the discovered modelId alone. NemoDoc resolves the current Hub commit before reading the original card.",
      );
    if (
      c.kind === "custom" &&
      !new Validator(allowed.inputSchema as Schema, "2020-12", true).validate(
        args,
      ).valid
    )
      throw new Error(
        "MCP tool arguments do not match its approved input schema.",
      );
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(40_000)]);
    const check = () => {
      bounded.throwIfAborted();
      this.tools(grants);
    };
    try {
      const result = await this.session(c, bounded, async (client, network) => {
        const live = await this.catalog(c, client, bounded);
        check();
        if (c.signature !== live.signature) {
          c.tested = false;
          c.revision = randomUUID();
          this.changed();
          throw new Error("MCP catalog changed.");
        }
        if (c.kind === "huggingface")
          return hubCall(
            client,
            name,
            args,
            network,
            bounded,
            c.token ?? c.oauth?.tokens?.access_token,
          );
        const result = await client.callTool(
          { name, arguments: args },
          { signal: bounded, timeout: 30_000 },
        );
        if (result.isError) throw new Error("MCP tool returned an error.");
        if (c.kind === "arxiv")
          return result.structuredContent as unknown as McpResearchResult;
        return customEvidence(result, c, name);
      });
      check();
      const serialized = JSON.stringify(result);
      if (
        Buffer.byteLength(serialized) > 96_000 ||
        this.secrets().some((s) => serialized.includes(s))
      )
        throw new Error("MCP returned sensitive or oversized content.");
      return result;
    } catch (error) {
      check();
      if (error instanceof McpHttpError) throw error;
      throw new Error(
        "The MCP research tool could not return verified source content. Check the connection or requested record.",
      );
    }
  }
}
