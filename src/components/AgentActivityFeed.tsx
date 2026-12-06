import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Check,
  ChevronRight,
  ClipboardCopy,
  Download,
  FileText,
  Globe2,
  LoaderCircle,
  Network,
  Search,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { apiJSON } from "../lib/api";
import { download } from "../lib/storage";
import { readCompleteTrace } from "../lib/trace-export";
import {
  buildAgentFeed,
  feedStageLabels,
  type FeedAction,
  type FeedAgent,
  type FeedSource,
} from "../lib/agent-feed";
import type { AgentRun } from "../agent-types";
import type { TraceDetail, TraceEvent, TraceEventPage } from "../trace-types";
import "./agent-activity-feed.css";

const time = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
const statusLabels = {
  running: "Working",
  completed: "Completed",
  failed: "Failed",
  rejected: "Not allowed",
  interrupted: "Interrupted",
};
const maxTimelineEvents = 50_000;

interface TraceActivityOptions {
  notebookId: string;
  traceId?: string;
  active?: boolean;
  onDetail?: (detail: TraceDetail) => void;
  onEventPage?: (page: TraceEventPage) => void;
}

export function useTraceActivity({
  notebookId,
  traceId,
  active,
  onDetail,
  onEventPage,
}: TraceActivityOptions) {
  const [detail, setDetail] = useState<TraceDetail>();
  const [page, setPage] = useState<TraceEventPage>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!traceId);
  const [limited, setLimited] = useState(false);
  const [revision, setRevision] = useState(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cursor = 0;
    let reachedLimit = false;
    let nextPublishAt = 0;
    const saved = new Map<string, TraceEvent>();
    setDetail(undefined);
    setPage(undefined);
    setError("");
    setLimited(false);
    setLoading(!!traceId);
    if (!traceId) return () => controller.abort();
    const root = `/api/agent/workspace/${encodeURIComponent(notebookId)}/traces/${encodeURIComponent(traceId)}`;
    const update = async () => {
      let poll = activeRef.current ?? true;
      try {
        const snapshot = await apiJSON<TraceDetail>(
          root,
          undefined,
          controller.signal,
        );
        if (snapshot.notebookId !== notebookId || snapshot.traceId !== traceId)
          throw new Error("The activity log does not belong to this notebook.");
        if (controller.signal.aborted) return;
        setDetail(snapshot);
        onDetail?.(snapshot);
        poll = ["running", "queued"].includes(snapshot.status);
        while (!reachedLimit) {
          const remaining = maxTimelineEvents - saved.size;
          const page = await apiJSON<TraceEventPage>(
            `${root}/events?after=${cursor}&limit=${Math.min(200, remaining) || 1}`,
            undefined,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          if (page.hasMore && page.nextCursor <= cursor)
            throw new Error(
              "The activity log could not advance. Try refreshing it.",
            );
          const accepted = page.events.slice(0, remaining);
          for (const event of accepted) {
            if (event.notebookId !== notebookId || event.traceId !== traceId)
              throw new Error(
                "An activity event does not belong to this notebook.",
              );
            saved.set(event.eventId, event);
          }
          // Keep the cursor on the last accepted event so manual paging can continue.
          const overflow = accepted.length < page.events.length;
          cursor = Math.max(
            cursor,
            overflow ? (accepted.at(-1)?.sequence ?? cursor) : page.nextCursor,
          );
          reachedLimit =
            overflow || (saved.size >= maxTimelineEvents && page.hasMore);
          if (reachedLimit) setLimited(true);
          if (
            !page.hasMore ||
            reachedLimit ||
            performance.now() >= nextPublishAt
          ) {
            const snapshot = {
              ...page,
              events: [...saved.values()],
              nextCursor: cursor,
              hasMore: page.hasMore || overflow,
            };
            setPage(snapshot);
            onEventPage?.(snapshot);
            nextPublishAt = performance.now() + 500;
          }
          if (!page.hasMore) break;
        }
        setError("");
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "Activity is unavailable.",
          );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          if (poll) timer = setTimeout(() => void update(), 2000);
        }
      }
    };
    void update();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [notebookId, traceId, revision, onDetail, onEventPage]);

  const currentDetail =
    detail?.notebookId === notebookId && detail.traceId === traceId
      ? detail
      : undefined;
  return {
    detail: currentDetail,
    page: currentDetail ? page : undefined,
    error,
    loading,
    limited,
    retry: () => setRevision((value) => value + 1),
  };
}

export function AgentActivityFeed({
  notebookId,
  traceId,
  run,
  active,
  showExport = true,
  onDetail,
  onEventPage,
}: TraceActivityOptions & { run?: AgentRun; showExport?: boolean }) {
  const { detail, page, error, loading, limited, retry } = useTraceActivity({
    notebookId,
    traceId,
    active: active ?? (run ? run.status === "running" : undefined),
    onDetail,
    onEventPage,
  });
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const currentRun = run?.notebookId === notebookId ? run : undefined;
  const groups = useMemo(
    () => buildAgentFeed(detail, page?.events ?? [], currentRun),
    [detail, page, currentRun],
  );
  const running = detail
    ? ["running", "queued"].includes(detail.status)
    : (active ?? currentRun?.status === "running");
  const exportTrace = async () => {
    if (!traceId) return;
    setExporting(true);
    setExportError("");
    try {
      const result = await readCompleteTrace(notebookId, traceId);
      download(
        new Blob([JSON.stringify(result, null, 2)], {
          type: "application/json",
        }),
        `agent-trace-${traceId}.json`,
      );
    } catch (cause) {
      setExportError(
        cause instanceof Error ? cause.message : "Trace export failed.",
      );
    } finally {
      setExporting(false);
    }
  };
  return (
    <section
      className="agent-activity-feed"
      aria-label="Agent work timeline"
      aria-busy={loading}
    >
      <header className="agent-feed-heading">
        <h4>Activity</h4>
        <div>
          {running && (
            <span className="agent-feed-live">
              <LoaderCircle size={13} /> Working
            </span>
          )}
          {traceId && showExport && (
            <button
              type="button"
              className="text-button"
              disabled={exporting}
              onClick={() => void exportTrace()}
            >
              <Download size={14} />{" "}
              {exporting ? "Exporting…" : "Download trace"}
            </button>
          )}
        </div>
      </header>
      {error && (
        <p className="agent-feed-error" role="alert">
          Could not refresh activity. {error}{" "}
          <button type="button" className="text-button" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {limited && (
        <p className="agent-feed-note" role="status">
          Showing the first {maxTimelineEvents.toLocaleString()} events. Open
          the technical trace in the dashboard to inspect later events.
        </p>
      )}
      {exportError && (
        <p className="agent-feed-error" role="alert">
          {exportError}
        </p>
      )}
      {loading && !page?.events.length && !run?.steps.length ? (
        <p className="agent-feed-note" role="status">
          Loading saved activity…
        </p>
      ) : (
        <ol className="agent-feed-agents">
          {groups.map((group) => (
            <AgentGroup key={group.id} group={group} />
          ))}
        </ol>
      )}
      {detail && (
        <p className="agent-feed-persistence">
          {detail.persistence === "persisted"
            ? "Trace saved to this notebook"
            : "Trace saved locally · database sync unavailable"}
        </p>
      )}
      {!traceId && !!run?.steps.length && (
        <p className="agent-feed-persistence">
          This older run has saved action history but no detailed trace.
        </p>
      )}
    </section>
  );
}

function AgentGroup({ group }: { group: FeedAgent }) {
  const [firstInspected, setFirstInspected] = useState<string>();
  const recentStart = Math.max(0, group.actions.length - 12);
  const anchor = firstInspected
    ? group.actions.findIndex((a) => a.id === firstInspected)
    : -1;
  const start = anchor < 0 ? recentStart : Math.min(recentStart, anchor);
  const Icon =
    group.kind === "web_researcher"
      ? Globe2
      : group.id === "assistant"
        ? Sparkles
        : FileText;
  const completed = group.actions.filter(
    (action) => action.status === "completed",
  ).length;
  return (
    <li className="agent-feed-agent" data-agent-kind={group.kind}>
      <details open>
        <summary>
          <span className="agent-feed-role-icon">
            <Icon size={16} aria-hidden="true" />
          </span>
          <span className="agent-feed-agent-name">{group.name}</span>
          <span className={`agent-feed-state is-${group.status}`}>
            {statusLabels[group.status]}
          </span>
          <ChevronRight
            aria-hidden="true"
            className="agent-feed-chevron"
            size={14}
          />
        </summary>
        <div className="agent-feed-agent-content">
          {group.assignment && (
            <ActionText label="Assignment" text={group.assignment} />
          )}
          {group.status === "running" && (
            <p className="agent-feed-note" role="status">
              {feedStageLabels[group.stage ?? ""] ??
                "Working on the assignment"}
            </p>
          )}
          {group.actions.length ? (
            <>
              {start > 0 && (
                <button
                  type="button"
                  className="text-button agent-feed-earlier"
                  onClick={() =>
                    setFirstInspected(group.actions[Math.max(0, start - 12)].id)
                  }
                >
                  Show {Math.min(12, start)} earlier action
                  {start === 1 ? "" : "s"}
                </button>
              )}
              <ol className="agent-feed-actions">
                {group.actions.slice(start).map((action) => (
                  <ActionRow
                    key={action.id}
                    action={action}
                    onInspect={() => setFirstInspected(group.actions[start].id)}
                  />
                ))}
              </ol>
            </>
          ) : (
            group.status !== "running" && (
              <p className="agent-feed-note">No tool actions were recorded.</p>
            )
          )}
          {group.status !== "running" && group.actions.length > 0 && (
            <p className="agent-feed-note">
              {completed} completed action{completed === 1 ? "" : "s"}
              {group.model ? ` · ${group.model}` : ""}
            </p>
          )}
          {group.error && <p className="agent-feed-error">{group.error}</p>}
          {group.status === "completed" && group.findings && (
            <Disclosure
              className="agent-feed-findings"
              label={group.noEvidence ? "Research outcome" : "Findings"}
            >
              <div className="agent-feed-findings-text">
                <ReactMarkdown
                  skipHtml
                  remarkPlugins={[remarkGfm]}
                  components={{
                    a: ({ children }) => <span>{children}</span>,
                    img: ({ alt }) => <span>{alt || "Image omitted"}</span>,
                  }}
                >
                  {group.findings}
                </ReactMarkdown>
              </div>
            </Disclosure>
          )}
        </div>
      </details>
    </li>
  );
}

function Disclosure({
  label,
  children,
  className = "",
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className={`agent-feed-disclosure ${className}`}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>
        <ChevronRight
          aria-hidden="true"
          className="agent-feed-chevron"
          size={13}
        />
        {label}
      </summary>
      {expanded && children}
    </details>
  );
}

function ActionText({ label, text }: { label: string; text: string }) {
  if (text.length <= 240 && text.split("\n", 4).length < 4) {
    return (
      <div className="agent-feed-field">
        <span>{label}</span>
        <p>{text}</p>
      </div>
    );
  }
  return (
    <Disclosure
      className="agent-feed-long-text"
      label={
        <>
          <span>Full {label.toLowerCase()}</span>
          <span className="agent-feed-preview" aria-hidden="true">
            {text.slice(0, 140).trim()}
            {text.length > 140 && "…"}
          </span>
        </>
      }
    >
      <p>{text}</p>
    </Disclosure>
  );
}

function SourceExcerpt({ source }: { source: FeedSource }) {
  const excerpt = source.excerpt;
  const [copyStatus, setCopyStatus] = useState("");
  return (
    <li>
      {source.citationId && (
        <span className="agent-feed-citation">[{source.citationId}]</span>
      )}
      <div>
        {source.url ? (
          <a href={source.url} target="_blank" rel="noreferrer">
            {source.title}
          </a>
        ) : (
          <span>{source.title}</span>
        )}
        {excerpt && (
          <Disclosure
            className="agent-feed-excerpt"
            label={source.candidate ? "Search excerpt" : "Retrieved excerpt"}
          >
            <blockquote>{excerpt}</blockquote>
            <button
              className="text-button agent-feed-copy"
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(excerpt);
                  setCopyStatus("Copied.");
                } catch {
                  setCopyStatus("Select the excerpt to copy it.");
                }
              }}
            >
              <ClipboardCopy size={13} aria-hidden="true" />
              Copy excerpt
            </button>
            {copyStatus && (
              <span className="agent-feed-copy-status" role="status">
                {copyStatus}
              </span>
            )}
          </Disclosure>
        )}
      </div>
    </li>
  );
}

function ActionRow({
  action,
  onInspect,
}: {
  action: FeedAction;
  onInspect: () => void;
}) {
  const [userExpanded, setUserExpanded] = useState<boolean>();
  const expanded = userExpanded ?? action.status === "running";
  const sourceRow = (source: FeedSource, index: number) => (
    <SourceExcerpt
      source={source}
      key={`${source.url ?? source.title}:${index}`}
    />
  );
  const Icon =
    action.status === "failed" || action.status === "rejected"
      ? TriangleAlert
      : action.status === "running"
        ? LoaderCircle
        : action.tool === "delegate_agents"
          ? Network
          : action.tool === "search_web"
            ? Search
            : action.tool.includes("web")
              ? Globe2
              : action.tool.includes("read") || action.tool.includes("source")
                ? FileText
                : Check;
  return (
    <li
      className={`agent-feed-action is-${action.status}`}
      data-action={action.tool}
    >
      <details open={expanded}>
        <summary
          onClick={(event) => {
            event.preventDefault();
            onInspect();
            setUserExpanded(!expanded);
          }}
        >
          <Icon
            size={15}
            className={action.status === "running" ? "agent-feed-spinner" : ""}
          />
          <span>{action.label}</span>
          {(action.status === "failed" ||
            action.status === "rejected" ||
            action.status === "interrupted") && (
            <span className="agent-feed-action-status">
              {statusLabels[action.status]}
            </span>
          )}
          <time dateTime={new Date(action.at).toISOString()}>
            {time(action.at)}
          </time>
          <ChevronRight
            aria-hidden="true"
            className="agent-feed-chevron"
            size={13}
          />
        </summary>
        {expanded && (
          <div className="agent-feed-action-detail">
            <code className="agent-feed-tool-name">{action.tool}</code>
            {action.query && <ActionText label="Query" text={action.query} />}
            {action.url && (
              <a href={action.url} target="_blank" rel="noreferrer">
                {action.url}
              </a>
            )}
            {action.summary && (
              <ActionText label="Result" text={action.summary} />
            )}
            {action.sources.some((source) => source.candidate) && (
              <p className="agent-feed-note">
                Search results · pages must be read before citing them
              </p>
            )}
            {!!action.sources.length && (
              <ul className="agent-feed-sources">
                {action.sources.slice(0, 3).map(sourceRow)}
              </ul>
            )}
            {action.sources.length > 3 && (
              <Disclosure
                label={`${action.sources.length - 3} more ${action.sources.length === 4 ? "source" : "sources"}`}
              >
                <ul className="agent-feed-sources">
                  {action.sources.slice(3).map(sourceRow)}
                </ul>
              </Disclosure>
            )}
          </div>
        )}
      </details>
    </li>
  );
}
