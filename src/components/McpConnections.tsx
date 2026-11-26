import { useEffect, useState } from "react";
import { apiJSON } from "../lib/api";
import type { McpGrant, McpPublicConnection } from "../mcp-types";
import "./research-sources.css";

const endpoint = "/api/mcp/connections";
const connectionsChanged = "nemodoc:mcp-connections-changed";

export function useMcpConnections(active: boolean) {
  const [servers, setServers] = useState<McpPublicConnection[]>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!active) return;
    const refresh = () => setReload((value) => value + 1);
    window.addEventListener(connectionsChanged, refresh);
    return () => window.removeEventListener(connectionsChanged, refresh);
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void apiJSON<{ connections: McpPublicConnection[] }>(
      endpoint,
      undefined,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setServers(data.connections ?? []);
        setError("");
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) {
          setError(cause.message);
          setServers([]);
        }
      });
    return () => controller.abort();
  }, [active, reload]);
  return {
    servers: servers ?? [],
    loading: servers === undefined && !error,
    error,
    refresh: () => setReload((value) => value + 1),
  };
}

export function McpConnections({ overview = false }: { overview?: boolean }) {
  const { servers, loading, error, refresh } = useMcpConnections(true);
  const [adding, setAdding] = useState(false);
  const notifyChanged = () =>
    window.dispatchEvent(new Event(connectionsChanged));
  const connected = servers.filter((server) => server.tested);
  return (
    <section className="agent-form mcp-connections" aria-label="MCP servers">
      <h3>MCP servers</h3>
      {loading && <p role="status">Loading MCP servers…</p>}
      {overview && !loading && !error && (
        <p className="mcp-connection-count" role="status">
          {connected.length} of {servers.length} connected
          <small>Based on the latest connection test.</small>
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={refresh}>
            Retry
          </button>
        </p>
      )}
      {(overview
        ? [...connected, ...servers.filter((server) => !server.tested)]
        : servers
      ).map((server) =>
        overview ? (
          <details className="mcp-connection-row" key={server.id}>
            <summary>
              <span className="mcp-connection-title">
                <strong>{server.name}</strong>
                <span
                  className="mcp-connection-status"
                  data-connected={server.tested}
                >
                  {server.tested ? "Connected" : "Setup required"}
                </span>
              </span>
              {server.tested && (
                <small>
                  Permitted tools · {server.permittedTools.join(", ") || "None"}
                </small>
              )}
            </summary>
            <ServerSettings
              server={server}
              refresh={notifyChanged}
              hideHeader
            />
          </details>
        ) : (
          <ServerSettings
            key={server.id}
            server={server}
            refresh={notifyChanged}
          />
        ),
      )}
      {adding ? (
        <ServerSettings
          refresh={() => {
            setAdding(false);
            notifyChanged();
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button
          className="secondary-button"
          type="button"
          onClick={() => setAdding(true)}
        >
          Add HTTPS server
        </button>
      )}
    </section>
  );
}

function ServerSettings({
  server,
  refresh,
  onCancel,
  hideHeader = false,
}: {
  server?: McpPublicConnection;
  refresh: () => void;
  onCancel?: () => void;
  hideHeader?: boolean;
}) {
  const [name, setName] = useState(server?.name ?? "");
  const [url, setUrl] = useState(server?.endpoint ?? "");
  const [auth, setAuth] = useState(server?.auth ?? "none");
  const [token, setToken] = useState("");
  const [clientId, setClientId] = useState(server?.clientId ?? "");
  const [selected, setSelected] = useState(server?.permittedTools ?? []);
  useEffect(() => {
    setSelected(server?.permittedTools ?? []);
  }, [server?.revision]);
  const [oauthUrl, setOauthUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(!server);
  const root = endpoint + "/" + encodeURIComponent(server?.id ?? "");
  const custom = !server || server.kind === "custom";
  const act = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Connection failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="mcp-server"
      aria-label={server?.name ?? "New MCP server"}
    >
      {server && !hideHeader && (
        <header>
          <h4>{server.name}</h4>
          <span
            className="mcp-connection-status"
            data-connected={server.tested}
          >
            {server.tested ? "Connected" : "Setup required"}
          </span>
        </header>
      )}
      {editing && (
        <form
          aria-label="MCP server settings"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await apiJSON(endpoint, {
                id: server?.id,
                name,
                kind: server?.kind ?? "custom",
                endpoint: custom ? url : undefined,
                auth,
                token: auth === "token" && token ? token : undefined,
                clientId: auth === "oauth" && clientId ? clientId : undefined,
              });
              setToken("");
              setEditing(false);
              refresh();
            });
          }}
        >
          {custom && (
            <>
              <label className="field-label">
                Server name
                <input
                  value={name}
                  required
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="field-label">
                HTTPS endpoint
                <input
                  type="url"
                  value={url}
                  required
                  placeholder="https://example.org/mcp"
                  onChange={(e) => setUrl(e.target.value)}
                />
              </label>
            </>
          )}
          <label className="field-label">
            Authentication
            <select
              value={auth}
              onChange={(e) =>
                setAuth(e.target.value as McpPublicConnection["auth"])
              }
            >
              <option value="none">Anonymous</option>
              <option value="token">Bearer token</option>
              <option value="oauth">OAuth</option>
            </select>
          </label>
          {auth === "token" && (
            <label className="field-label">
              Server token
              <input
                type="password"
                autoComplete="new-password"
                value={token}
                required={!server?.hasCredential}
                placeholder={server?.hasCredential ? "Saved token" : ""}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
          )}
          {auth === "oauth" && (
            <label className="field-label">
              OAuth client ID (if registered)
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
            </label>
          )}
          <div className="workflow-buttons">
            <button className="primary-button" disabled={busy}>
              Save server
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setToken("");
                if (onCancel) onCancel();
                else setEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {server && !editing && (
        <>
          {server.endpoint && (
            <small className="mcp-uri">{server.endpoint}</small>
          )}
          <div className="workflow-buttons">
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  try {
                    await apiJSON(root + "/test", {});
                    setMessage("Connection tested.");
                  } finally {
                    refresh();
                  }
                })
              }
            >
              {busy ? "Working…" : "Test connection"}
            </button>
            {server.kind !== "arxiv" && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  setName(server.name);
                  setUrl(server.endpoint);
                  setAuth(server.auth);
                  setToken("");
                  setClientId(server.clientId ?? "");
                  setOauthUrl("");
                  setEditing(true);
                }}
              >
                Edit server
              </button>
            )}
            {server.auth === "oauth" && (
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await apiJSON<{ authorizationUrl: string }>(
                      root + "/oauth",
                      {},
                    );
                    if (new URL(result.authorizationUrl).protocol !== "https:")
                      throw new Error(
                        "OAuth requires an HTTPS authorization page.",
                      );
                    setOauthUrl(result.authorizationUrl);
                  })
                }
              >
                Authorize server
              </button>
            )}
            {custom && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await fetch(root, { method: "DELETE" });
                    if (!result.ok) throw new Error("Could not remove server.");
                    refresh();
                  })
                }
              >
                Disconnect
              </button>
            )}
          </div>
          {oauthUrl && (
            <p>
              <a href={oauthUrl} target="_blank" rel="noreferrer">
                Open authorization page
              </a>{" "}
              · Test the connection after signing in.
            </p>
          )}
          {server.tested && (
            <fieldset>
              <legend>Permitted research tools</legend>
              {server.tools.map((tool) => (
                <label className="check-field" key={tool.name}>
                  <input
                    type="checkbox"
                    checked={selected.includes(tool.name)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, tool.name]
                          : selected.filter((t) => t !== tool.name),
                      )
                    }
                  />
                  <span>
                    {tool.name}
                    <small>{tool.description}</small>
                  </span>
                </label>
              ))}
              <button
                className="secondary-button"
                disabled={
                  busy ||
                  (server.permittedTools.length === selected.length &&
                    selected.every((n) => server.permittedTools.includes(n)))
                }
                onClick={() =>
                  void act(async () => {
                    await apiJSON(root + "/tools", { toolNames: selected });
                    setMessage("Research permissions saved.");
                    refresh();
                  })
                }
              >
                Save tool permissions
              </button>
            </fieldset>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

export function ReviewMcpWatch({
  id,
  grants,
  onResume,
  onSettings,
}: {
  id: string;
  grants: McpGrant[];
  onResume: () => Promise<void>;
  onSettings: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const { servers, error } = useMcpConnections(reviewing);
  const [errorMessage, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const approved = grants.flatMap((grant) => {
    const server = servers.find((s) => s.id === grant.serverId && s.tested);
    const toolNames = grant.toolNames.filter((t) =>
      server?.permittedTools.includes(t),
    );
    return server && toolNames.length
      ? [{ serverId: server.id, revision: server.revision, toolNames }]
      : [];
  });
  return (
    <div>
      <button
        type="button"
        className="text-button"
        onClick={() => setReviewing(!reviewing)}
      >
        Review watch connections
      </button>
      {reviewing && (
        <div>
          {grants.map((g) => {
            const server = servers.find((s) => s.id === g.serverId);
            return (
              <section key={g.serverId} className="mcp-server">
                <strong>{server?.name ?? g.serverId}</strong>
                <small>{server?.endpoint}</small>
                {g.toolNames.map((name) => {
                  const tool = server?.tools.find((t) => t.name === name);
                  if (
                    !tool ||
                    !approved.some(
                      (a) =>
                        a.serverId === g.serverId && a.toolNames.includes(name),
                    )
                  )
                    return <p key={name}>{name} (unavailable)</p>;
                  return (
                    <details key={name}>
                      <summary>{name}</summary>
                      <p>{tool.description}</p>
                      <pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre>
                    </details>
                  );
                })}
              </section>
            );
          })}
          <button
            type="button"
            className="secondary-button"
            onClick={onSettings}
          >
            Manage MCP servers
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={busy || !approved.length}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await apiJSON("/api/agent/task/mcp-review", {
                  id,
                  mcpSources: approved,
                });
                await onResume();
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "Could not resume watch.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            Approve available tools and resume
          </button>
          {(error || errorMessage) && (
            <p role="alert">{error || errorMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}
