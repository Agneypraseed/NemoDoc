import {
  createElement,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Code2,
  Download,
  FileText,
  FolderOpen,
  X,
  NotebookPen,
} from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AgentRun } from "../agent-types";
import type { WorkflowRun } from "../workspace-types";
import type { Citation, Source } from "../types";
import {
  researchReportDocument,
  type ResearchReportEvidence,
} from "../lib/research-report";
import { citationMarkdown } from "../lib/citations";
import { mapMarkdownProse } from "../lib/visible-answer";
import { download } from "../lib/storage";
import "./research-reader.css";

const markdownPlugins = [remarkGfm];

// Exported reports identify their evidence with numbered Markdown headings.
function linkFileCitations(markdown: string) {
  const counts = new Map<number, number>();
  const headings = /^#{1,6}[ \t]+\[(\d+)\](?=[ \t])/gm;
  mapMarkdownProse(
    markdown,
    (part) => {
      for (const match of part.matchAll(headings)) {
        const id = Number(match[1]);
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      return "";
    },
    () => "",
  );
  const ids = new Set([...counts.keys()].filter((id) => counts.get(id) === 1));
  const references = [...ids].map((id) => ({ id }));
  const text = mapMarkdownProse(markdown, (part) =>
    part
      .split(/(^#{1,6}[ \t]+[^\n]*$)/gm)
      .map((text) =>
        /^#{1,6}[ \t]/.test(text) ? text : citationMarkdown(text, references),
      )
      .join(""),
  );
  return { text, ids };
}

function SourcePassage({
  id,
  evidence,
  local,
  onCitation,
}: {
  id: string;
  evidence: ResearchReportEvidence;
  local?: Citation;
  onCitation?: (c: Citation) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      id={id}
      className="research-source-entry"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <ChevronRight size={15} aria-hidden="true" />
        {evidence.heading}
      </summary>
      {open && (
        <div className="research-source-body">
          <ReactMarkdown
            skipHtml
            disallowedElements={["img"]}
            remarkPlugins={markdownPlugins}
            components={{
              a: ({ href, children }) =>
                href && /^https?:\/\//i.test(href) ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open cited page"
                  >
                    {children}
                  </a>
                ) : (
                  <>{children}</>
                ),
            }}
          >
            {evidence.markdown}
          </ReactMarkdown>
          {local && onCitation && (
            <button
              type="button"
              className="text-button"
              onClick={() => onCitation(local)}
            >
              Open notebook page {local.page}
            </button>
          )}
        </div>
      )}
    </details>
  );
}

export function ResearchReportReader({
  run,
  sources,
  history,
  saved,
  onSave,
  onCitation,
  children,
}: {
  run: AgentRun | WorkflowRun;
  sources: Source[];
  history?: AgentRun[];
  saved: boolean;
  onSave?: () => void;
  onCitation?: (c: Citation) => void;
  children?: ReactNode;
}) {
  const doc = useMemo(
    () => researchReportDocument(run, { sources, history }),
    [run, sources, history],
  );
  const [mode, setMode] = useState<"preview" | "markdown">("preview");
  const [openedFile, setOpenedFile] = useState<{
    name: string;
    text: string;
  }>();
  const [fileError, setFileError] = useState("");
  const filePicker = useRef<HTMLInputElement>(null);
  const fileRequest = useRef(0);
  const section = useRef<HTMLElement>(null);
  const prefix = useId();
  const isAgent = "sent" in run;
  const title = isAgent ? run.title : run.prompt;
  const fileHeading = openedFile?.text.match(
    /^\uFEFF?#{1,2}[ \t]+([^\r\n]+)\r?\n/,
  );
  const reportText = openedFile?.text ?? doc.markdown;
  const filePreview = useMemo(
    () =>
      openedFile
        ? linkFileCitations(openedFile.text.slice(fileHeading?.[0].length ?? 0))
        : undefined,
    [openedFile, fileHeading?.[0]],
  );
  const fileHeadingElement = useCallback<
    Exclude<NonNullable<Components["h2"]>, string>
  >(
    ({ node, children }) => {
      const first = node?.children[0];
      const id =
        first?.type === "text" && /^\[(\d+)\]\s/.exec(first.value)?.[1];
      return createElement(
        node?.tagName ?? "h2",
        id && filePreview?.ids.has(Number(id))
          ? { id: prefix + "-file-source-" + id, tabIndex: -1 }
          : {},
        children,
      );
    },
    [filePreview, prefix],
  );
  const prompt = isAgent ? run.sent.prompt : run.prompt;
  const date = new Date(
    run.finishedAt ?? (isAgent ? run.startedAt : run.createdAt),
  );
  const anchors = new Map<number, string>();
  doc.evidence.forEach((e, i) => {
    if (e.citationId !== undefined && (!e.runId || e.runId === run.id))
      anchors.set(e.citationId, `${prefix}-source-${i}`);
  });
  const refs = run.citations.map((c) => ({
    id: c.id,
    page: "kind" in c && c.kind ? undefined : c.page,
  }));
  if ("workflow" in run)
    for (const e of [...(run.webEvidence ?? []), ...(run.evidence ?? [])])
      refs.push({ id: e.id, page: undefined });
  const openEvidence = (id: string) => {
    const detail = document.getElementById(id);
    if (!detail || !section.current?.contains(detail)) return;
    if (detail instanceof HTMLDetailsElement) {
      detail.open = true;
      detail.querySelector("summary")?.focus({ preventScroll: true });
    } else {
      detail.focus({ preventScroll: true });
    }
    detail.scrollIntoView({ block: "nearest" });
  };
  return (
    <section
      className="research-reader"
      ref={section}
      aria-label="Research report reader"
    >
      <header className="research-reader-header">
        <div className="research-reader-icon" aria-hidden="true">
          <FileText size={24} strokeWidth={1.4} />
        </div>
        <div>
          <span className="research-reader-kind">
            {openedFile ? "Local Markdown preview" : "Research report"}
          </span>
          <h3>{openedFile ? (fileHeading?.[1] ?? openedFile.name) : title}</h3>
          {openedFile ? (
            <div className="research-byline">{openedFile.name}</div>
          ) : (
            <div className="research-byline">
              <span className={`research-state agent-status ${run.status}`}>
                {run.status === "completed" && <Check size={13} />} {run.status}
              </span>
              <time dateTime={date.toISOString()}>
                {date.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </time>
              <span>
                {doc.evidence.length}{" "}
                {doc.evidence.length === 1
                  ? "source passage"
                  : "source passages"}
              </span>
            </div>
          )}
        </div>
      </header>
      <div className="research-reader-bar">
        <div
          className="research-mode-picker"
          role="group"
          aria-label="Report format"
        >
          <button
            type="button"
            aria-pressed={mode === "preview"}
            onClick={() => setMode("preview")}
          >
            <BookOpen size={15} />
            Preview
          </button>
          <button
            type="button"
            aria-pressed={mode === "markdown"}
            onClick={() => setMode("markdown")}
          >
            <Code2 size={15} />
            Markdown
          </button>
        </div>
        <div className="research-reader-actions">
          <input
            type="file"
            hidden
            ref={filePicker}
            accept=".md,.markdown,.mdown,text/markdown"
            aria-label="Choose a Markdown file"
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              const request = ++fileRequest.current;
              setFileError("");
              try {
                const contents = await file.text();
                if (request === fileRequest.current) {
                  setOpenedFile({ name: file.name, text: contents });
                  setMode("preview");
                }
              } catch {
                if (request === fileRequest.current)
                  setFileError("This Markdown file could not be read.");
              }
            }}
          />
          <button
            type="button"
            aria-label={
              openedFile ? "Return to agent report" : "Open Markdown file"
            }
            title={
              openedFile
                ? "Return to agent report"
                : "Preview a Markdown file from this device"
            }
            onClick={() => {
              if (!openedFile) return filePicker.current?.click();
              fileRequest.current++;
              setOpenedFile(undefined);
              setFileError("");
              setMode("preview");
            }}
          >
            {openedFile ? <X size={15} /> : <FolderOpen size={15} />}
            <span>{openedFile ? "Close file" : "Open .md"}</span>
          </button>
          <button
            type="button"
            aria-label="Download report"
            title="Download Markdown"
            onClick={() =>
              download(
                new Blob([reportText], {
                  type: "text/markdown;charset=utf-8",
                }),
                openedFile?.name ?? `research-${run.id}.md`,
              )
            }
          >
            <Download size={15} />
            <span>Download</span>
          </button>
          {onSave && !openedFile && (
            <button
              type="button"
              aria-label={saved ? "Saved to Notes" : "Save report to Notes"}
              disabled={saved}
              onClick={onSave}
            >
              {saved ? <Check size={15} /> : <NotebookPen size={15} />}
              <span>{saved ? "Saved to Notes" : "Save to Notes"}</span>
            </button>
          )}
        </div>
      </div>
      {fileError && (
        <p role="alert" className="form-error">
          {fileError}
        </p>
      )}
      {mode === "markdown" ? (
        <pre
          className="research-markdown-source"
          tabIndex={0}
          aria-label="Report Markdown source"
        >
          <code>{reportText}</code>
        </pre>
      ) : (
        <div className="research-reader-page">
          {!openedFile && prompt !== title && (
            <details className="research-question">
              <summary>Research question</summary>
              <p>{prompt}</p>
            </details>
          )}
          {(!openedFile && children) || (
            <div className="markdown research-prose">
              <ReactMarkdown
                skipHtml
                disallowedElements={["img"]}
                remarkPlugins={markdownPlugins}
                components={{
                  ...(openedFile && {
                    h1: fileHeadingElement,
                    h2: fileHeadingElement,
                    h3: fileHeadingElement,
                    h4: fileHeadingElement,
                    h5: fileHeadingElement,
                    h6: fileHeadingElement,
                  }),
                  a: ({ href, children }) => {
                    const match = /^#citation-(\d+)$/.exec(href ?? "");
                    if (match) {
                      const id = openedFile
                        ? filePreview?.ids.has(Number(match[1])) &&
                          prefix + "-file-source-" + match[1]
                        : anchors.get(Number(match[1]));
                      return id ? (
                        <button
                          type="button"
                          className="research-reference"
                          aria-label={`Read source ${match[1]}`}
                          onClick={() => openEvidence(id)}
                        >
                          [{match[1]}]
                        </button>
                      ) : (
                        <>{`[${match[1]}]`}</>
                      );
                    }
                    return href && /^https?:\/\//i.test(href) ? (
                      <a href={href} rel="noreferrer" target="_blank">
                        {children}
                      </a>
                    ) : (
                      <>{children}</>
                    );
                  },
                }}
              >
                {filePreview?.text ??
                  mapMarkdownProse(doc.narrative, (text) =>
                    citationMarkdown(text, refs),
                  )}
              </ReactMarkdown>
            </div>
          )}
          {!openedFile && !!doc.evidence.length && (
            <section className="research-evidence" aria-label="Cited evidence">
              <h4>Cited evidence</h4>
              {doc.evidence.map((e, index) => {
                const local =
                  (!e.runId || e.runId === run.id) &&
                  run.citations.find(
                    (c) =>
                      c.id === e.citationId &&
                      !("kind" in c && c.kind) &&
                      sources.some(
                        (s) =>
                          s.notebookId === run.notebookId &&
                          s.id === c.sourceId,
                      ),
                  );
                return (
                  <SourcePassage
                    id={`${prefix}-source-${index}`}
                    key={`${e.runId ?? run.id}-${index}`}
                    evidence={e}
                    local={local || undefined}
                    onCitation={onCitation}
                  />
                );
              })}
            </section>
          )}
        </div>
      )}
    </section>
  );
}
