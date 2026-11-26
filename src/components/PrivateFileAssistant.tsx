import { useEffect, useRef, useState } from "react";
import { MAX_JSON_REQUEST_BYTES, MAX_REQUEST_SOURCES } from "../request-limits";
import { sourceRequestBody } from "../lib/request-body";
import type { Citation, Source } from "../types";

type PrivateSource = Pick<Source, "id" | "name" | "pages">;
type PrivateAnswer = { answer: string; citations: Citation[] };
const onDevice = () =>
  ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

async function privateRequest<T>(
  route: "models" | "ask",
  body: string,
  signal: AbortSignal,
): Promise<T> {
  if (!onDevice())
    throw new Error("Open NemoDoc directly on this device’s loopback address.");
  const response = await fetch("/api/private-assistant/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    mode: "same-origin",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal,
    body,
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "The private request failed.");
  return result;
}

async function readFile(
  file: File,
  progress: (message: string) => void,
): Promise<PrivateSource> {
  if (/\.(pdf|pptx)$/i.test(file.name)) {
    const { importDocument } = await import("../lib/documents");
    const { id, name, pages } = await importDocument(
      file,
      "private-session",
      progress,
    );
    return { id, name, pages };
  }
  if (!/\.(txt|md|markdown)$/i.test(file.name))
    throw new Error("Choose PDF, PowerPoint, Markdown or plain-text files.");
  if (file.size > MAX_JSON_REQUEST_BYTES)
    throw new Error("Choose a smaller text file.");
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error("Save this text file using UTF-8 encoding.");
  }
  return {
    id: crypto.randomUUID(),
    name: file.name,
    pages: content.match(/[\s\S]{1,24000}/g) ?? [],
  };
}

export function PrivateFileAssistant() {
  const [port, setPort] = useState("11434");
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [files, setFiles] = useState<PrivateSource[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<PrivateAnswer>();
  const [action, setAction] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  const start = async (
    action: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) => {
    active.current?.abort();
    const current = new AbortController();
    active.current = current;
    setAction(action);
    setError("");
    setNotice("");
    try {
      await work(current.signal);
    } catch (cause) {
      if (!current.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "The private request failed.",
        );
    } finally {
      if (!current.signal.aborted) setAction("");
    }
  };
  if (!onDevice())
    return (
      <p className="form-error" role="alert">
        Open NemoDoc on localhost to use files on this device.
      </p>
    );
  return (
    <section
      className="agent-assistant-workspace"
      aria-label="Private file assistant"
    >
      <header className="agent-assistant-heading">
        <h3>Private file assistant</h3>
      </header>
      <p>
        Ask an installed Ollama model about files on this device. NemoDoc clears
        the selected files and answers when you leave this panel.
      </p>
      <form
        className="agent-form"
        onSubmit={(event) => {
          event.preventDefault();
          void start("Reading installed models…", async (signal) => {
            setModels([]);
            setModel("");
            setAnswer(undefined);
            const { models } = await privateRequest<{ models: string[] }>(
              "models",
              JSON.stringify({ port: Number(port) }),
              signal,
            );
            if (signal.aborted) return;
            setModels(models);
            setModel(models[0] ?? "");
            setNotice(
              models.length
                ? "Connected to local Ollama."
                : "Install a local Nemotron chat model in Ollama, then refresh the list.",
            );
          });
        }}
      >
        <label className="field-label">
          Local Ollama port
          <input
            type="number"
            min="1"
            max="65535"
            required
            value={port}
            disabled={!!action}
            onChange={(event) => {
              setPort(event.target.value);
              setModel("");
              setModels([]);
              setAnswer(undefined);
              setError("");
              setNotice("");
            }}
          />
        </label>
        <button className="secondary-button" disabled={!!action} type="submit">
          Find local models
        </button>
      </form>
      <form
        className="agent-form"
        onSubmit={(event) => {
          event.preventDefault();
          void start(
            "Reading selected passages with the local model…",
            async (signal) => {
              setAnswer(undefined);
              const body = sourceRequestBody({
                sources: files,
                port: Number(port),
                model,
                question,
              });
              const result = await privateRequest<PrivateAnswer>(
                "ask",
                body,
                signal,
              );
              if (!signal.aborted) setAnswer(result);
            },
          );
        }}
      >
        <label className="field-label">
          Local model
          <select
            value={model}
            disabled={!models.length || !!action}
            onChange={(event) => {
              setModel(event.target.value);
              setAnswer(undefined);
            }}
          >
            {!models.length && (
              <option value="">Find installed models first</option>
            )}
            {models.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
        <label className="field-label">
          Private files
          <input
            type="file"
            multiple
            accept=".pdf,.pptx,.md,.markdown,.txt"
            disabled={!!action}
            onChange={(event) => {
              const selected = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (!selected.length) return;
              void start("Reading selected files…", async (signal) => {
                if (files.length + selected.length > MAX_REQUEST_SOURCES)
                  throw new Error(`Select up to ${MAX_REQUEST_SOURCES} files.`);
                const incoming = [...files];
                for (const file of selected) {
                  if (signal.aborted) return;
                  const source = await readFile(file, (message) => {
                    if (!signal.aborted) setAction(message);
                  });
                  if (!source.pages.some((p) => p.trim()))
                    throw new Error(
                      `${source.name} has no readable text. Use a text-based copy.`,
                    );
                  incoming.push(source);
                }
                sourceRequestBody({ sources: incoming });
                if (!signal.aborted) {
                  setFiles(incoming);
                  setAnswer(undefined);
                }
              });
            }}
          />
        </label>
        {files.length > 0 && (
          <ul>
            {files.map((file) => (
              <li key={file.id}>
                {file.name}{" "}
                <button
                  type="button"
                  className="text-button"
                  aria-label={`Remove ${file.name}`}
                  disabled={!!action}
                  onClick={() => {
                    setFiles((previous) =>
                      previous.filter((value) => value.id !== file.id),
                    );
                    setAnswer(undefined);
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <label className="field-label">
          Question about private files
          <textarea
            value={question}
            maxLength={4000}
            rows={3}
            required
            disabled={!!action}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>
        <div className="agent-actions">
          <button
            className="primary-button"
            type="submit"
            disabled={!model || !files.length || !question.trim() || !!action}
          >
            Ask local model
          </button>
          {action && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                active.current?.abort();
                setAction("");
                setNotice("Stopped.");
              }}
            >
              Stop
            </button>
          )}
        </div>
      </form>
      {(action || notice) && <p role="status">{action || notice}</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {answer && (
        <article className="agent-result" aria-label="Private answer">
          <h4>Answer</h4>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {answer.answer}
          </p>
          {answer.citations.map((c) => (
            <details key={c.id}>
              <summary>
                [{c.id}] {c.sourceName} ·{" "}
                {/\.pdf$/i.test(c.sourceName)
                  ? "Page"
                  : /\.pptx$/i.test(c.sourceName)
                    ? "Slide"
                    : "Section"}{" "}
                {c.page}
              </summary>
              <blockquote>{c.text}</blockquote>
            </details>
          ))}
        </article>
      )}
    </section>
  );
}
