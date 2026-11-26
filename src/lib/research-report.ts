import type { AgentCitation, AgentRun } from "../agent-types";
import type {
  ShortlistCandidate,
  ShortlistObservation,
} from "../shortlist-types";
import type { Notebook, Source } from "../types";
import type { WorkflowRun } from "../workspace-types";
import { citationReferences } from "./citations";
import { fieldLabel } from "./shortlist-view";
import { mapMarkdownProse, visibleAnswer } from "./visible-answer";

type Run = AgentRun | WorkflowRun;
export interface ResearchReportOptions {
  sources?: readonly Source[];
  history?: readonly AgentRun[];
}
export interface ResearchReportEvidence {
  heading: string;
  markdown: string;
  citationId?: number;
  runId?: string;
}
export interface ResearchReportDocument {
  body: string;
  narrative: string;
  markdown: string;
  evidence: ResearchReportEvidence[];
}

const singleLine = (text: string) => text.replace(/\s+/g, " ").trim();
const timestamp = (value?: number) =>
  typeof value === "number" && Number.isFinite(new Date(value).getTime())
    ? new Date(value).toISOString()
    : undefined;
function backticks(text: string, minimum: number) {
  let length = minimum;
  for (const match of text.matchAll(/`+/g))
    length = Math.max(length, match[0].length + 1);
  return "`".repeat(length);
}
function inline(text: string) {
  const value = singleLine(text);
  const mark = backticks(value, 1);
  return mark + " " + value + " " + mark;
}
function passage(text: string) {
  const fence = backticks(text, 3);
  return fence + "text\n" + text + (text.endsWith("\n") ? "" : "\n") + fence;
}
// Leave ordinary Markdown and public hyperlinks intact. If prose contains an
// embed, raw HTML, a reference definition or a non-HTTP link, render its
// link syntax literally while retaining the genuine numeric citations.
function prose(text: string) {
  if (
    !/!\[|<(?!https?:\/\/[^<>\s]+>)[a-z!/?]|\]\s*\((?!\s*<?https?:\/\/)|^\s{0,3}\[[^\n]+\]:/im.test(
      text,
    )
  )
    return text;
  const neutralize = (part: string) =>
    part
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(
        /\[(?!(?:\d[\d\s,;]*(?:,\s*p(?:age)?\.?\s*\d+)?)\](?![:([]))/gi,
        "&#91;",
      );
  return mapMarkdownProse(text, neutralize);
}
function label(text: string) {
  const title = singleLine(text);
  if (/^[\p{L}\p{N}][\p{L}\p{N} .,_()/+-]*$/u.test(title)) return title;
  return title.replace(
    /[&<>\x5b\x5d*_`\\#!|~]/g,
    (c) => "&#" + c.charCodeAt(0) + ";",
  );
}
function locator(value: string) {
  const url = URL.parse(value);
  if (url && (url.username || url.password))
    return "Address with embedded credentials withheld";
  if (url && /^https?:$/.test(url.protocol) && !/[<>\u0000-\u0020]/.test(value))
    return "<" + url.href + ">";
  return inline(value);
}
function localPage(
  sourceId: string,
  page: number,
  run: Run,
  sources?: readonly Source[],
) {
  if (sourceId.startsWith("notes:"))
    return (
      sourceId === "notes:" + run.notebookId &&
      Number.isInteger(page) &&
      page > 0
    );
  return (
    !sources ||
    sources.some(
      (s) =>
        s.notebookId === run.notebookId &&
        s.id === sourceId &&
        Number.isInteger(page) &&
        page >= 1 &&
        !!s.pages[page - 1],
    )
  );
}
function citationUri(c: AgentCitation) {
  return (
    c.sourceUri ??
    c.url ??
    "nemodoc:source/" + encodeURIComponent(c.sourceId) + "?page=" + c.page
  );
}
function observationAvailable(
  item: ShortlistObservation,
  run: Run,
  sources?: readonly Source[],
) {
  if (!item.sourceUri.startsWith("nemodoc:source/")) return true;
  const url = URL.parse(item.sourceUri);
  if (!url) return false;
  try {
    const id = decodeURIComponent(url.pathname.slice("source/".length));
    if (id.startsWith("file:")) return true;
    return localPage(id, Number(url.searchParams.get("page")), run, sources);
  } catch {
    return false;
  }
}
function sourceSection(
  c: AgentCitation,
  run: Run,
  sources?: readonly Source[],
  historical = false,
): ResearchReportEvidence {
  const notes = c.sourceId === "notes:" + run.notebookId;
  const source = sources?.find(
    (s) => s.id === c.sourceId && s.notebookId === run.notebookId,
  );
  const kind =
    c.kind === "mcp"
      ? ["MCP", c.serverId, c.evidenceLevel].filter(Boolean).join(" · ")
      : c.kind === "web"
        ? "Public web page"
        : c.kind === "file"
          ? "Local text file"
          : notes
            ? "Notebook notes snapshot"
            : source?.kind === "pptx"
              ? "Notebook slide"
              : "Notebook document";
  const details = [label(kind)];
  if (!c.kind)
    details.push(
      (notes ? "Chunk " : source?.kind === "pptx" ? "Slide " : "Page ") +
        c.page,
    );
  if (c.entityId) details.push("Record " + inline(c.entityId));
  if (c.revision) details.push("Revision " + inline(c.revision));
  else if ("workflow" in run && !c.kind && run.snapshotRevision)
    details.push("Notebook snapshot " + inline(run.snapshotRevision));
  const date = timestamp(c.retrievedAt);
  if (date) details.push("retrieved " + date);
  else {
    const runDate = timestamp(
      run.startedAt ?? ("createdAt" in run ? run.createdAt : undefined),
    );
    details.push(
      runDate
        ? "retrieval time not recorded, run dated " + runDate
        : "retrieval time not recorded",
    );
  }
  const uri = citationUri(c);
  return {
    citationId: c.id,
    runId: run.id,
    heading:
      "[" +
      c.id +
      "] " +
      singleLine(c.sourceName) +
      (historical ? " · previous run " + run.id : ""),
    markdown: [
      details.join(" · "),
      "Source " + locator(uri),
      ...(c.url && c.url !== uri ? ["URL " + locator(c.url)] : []),
      ...(c.sourceId !== uri ? ["Source ID " + inline(c.sourceId)] : []),
      passage(c.text),
    ].join("\n\n"),
  };
}

export function researchReportDocument(
  run: Run,
  options: ResearchReportOptions | boolean = {},
): ResearchReportDocument {
  // The former boolean selected specialist findings for downloaded workflow
  // reports. All destinations now include the same completed specialist findings.
  const { sources, history = [] } = typeof options === "boolean" ? {} : options;
  const workflow = "workflow" in run;
  const evidence = new Map<string, ResearchReportEvidence>();
  const sectionKey = (runId: string, id: number) => JSON.stringify([runId, id]);
  const allowed = (c: AgentCitation) =>
    c.kind || localPage(c.sourceId, c.page, run, sources);
  const addSource = (c: AgentCitation, origin: Run = run) => {
    if (!allowed(c)) return;
    const key = sectionKey(origin.id, c.id);
    if (!evidence.has(key))
      evidence.set(
        key,
        sourceSection(c, origin, sources, origin.id !== run.id),
      );
  };
  const citations = run.citations.filter(allowed);
  const web = workflow ? (run.webEvidence ?? []) : [];
  const query = workflow ? (run.evidence ?? []) : [];
  const refs = [
    ...citations.map((c) => ({ id: c.id, page: c.kind ? undefined : c.page })),
    ...web,
    ...query,
  ];
  const used = new Set<number>();
  const addCited = (text: string, granted?: number[]) => {
    const narrative = mapMarkdownProse(
      text,
      (s) => s,
      () => " ",
    );
    for (const id of citationReferences(narrative, refs))
      if (!granted || granted.includes(id)) used.add(id);
  };
  const content =
    run.status === "completed" ? visibleAnswer(run.answer).trim() : "";
  addCited(content);
  const specialists = workflow
    ? (run.researchTeam ?? []).map((a) => ({
        name: a.name,
        assignment: a.focus,
        status: a.status,
        model: a.returnedModel ?? a.assignedModel,
        answer: a.answer,
        ids: a.citationIds,
      }))
    : (run.agents ?? []).map((a) => ({
        name: a.name,
        assignment: a.assignment,
        status: a.status,
        model: a.model,
        answer: a.answer,
        ids: a.citationIds,
      }));
  const findings: string[] = [];
  for (const person of specialists) {
    if (person.status !== "completed" || !person.answer?.trim()) continue;
    const answer = visibleAnswer(person.answer).trim();
    addCited(answer, person.ids);
    if (!answer || answer === content) continue;
    findings.push("#### " + label(person.name), prose(answer));
  }
  for (const c of citations) if (used.has(c.id)) addSource(c);
  for (const item of web)
    if (used.has(item.id)) {
      const section = sourceSection(
        {
          id: item.id,
          sourceName: item.title,
          sourceId: item.url,
          kind: "web",
          page: 1,
          url: item.url,
          text: item.text,
          retrievedAt: item.retrievedAt,
        },
        run,
      );
      if (item.publishedAt)
        section.markdown =
          "Published " + label(item.publishedAt) + "\n\n" + section.markdown;
      evidence.set(sectionKey(run.id, item.id), section);
    }
  for (const item of query)
    if (used.has(item.id)) {
      // Source-scoped queries can contain notes from sources removed since the run.
      const records = item.records.filter(
        (row) =>
          (!row.notebookId || row.notebookId === run.notebookId) &&
          (!sources ||
            typeof row.sourceId !== "string" ||
            row.sourceId === "notes:" + run.notebookId ||
            sources.some(
              (s) => s.id === row.sourceId && s.notebookId === run.notebookId,
            )),
      );
      if (item.records.length && !records.length) continue;
      evidence.set(sectionKey(run.id, item.id), {
        heading: "[" + item.id + "] Notebook " + item.kind + " query",
        runId: run.id,
        citationId: item.id,
        markdown: [
          "Notebook query · " +
            label(item.backend) +
            " · retrieved " +
            timestamp(item.at),
          "Source " + inline("nemodoc:query/" + run.id + "/" + item.id),
          ...(item.truncated ? ["The stored query result was truncated."] : []),
          passage(JSON.stringify(records, null, 2)),
        ].join("\n\n"),
      });
    }

  const trackObservation = (
    item: ShortlistObservation,
    previousId?: string,
  ) => {
    if (!observationAvailable(item, run, sources)) return false;
    const origins =
      previousId && !workflow
        ? history
            .filter(
              (old) =>
                old.id !== run.id &&
                old.notebookId === run.notebookId &&
                old.taskId === run.taskId &&
                old.startedAt <= run.startedAt,
            )
            .sort(
              (a, b) =>
                Number(b.id === previousId) - Number(a.id === previousId),
            )
        : previousId
          ? []
          : [run];
    for (const origin of origins) {
      // IDs restart for every run. A degraded baseline can retain a receipt from
      // several runs ago; match its source, revision, time and excerpt as well.
      const c = origin.citations.find(
        (c) =>
          c.id === item.citationId &&
          citationUri(c) === item.sourceUri &&
          c.revision === item.revision &&
          (!previousId ||
            (c.retrievedAt ?? origin.startedAt) === item.retrievedAt) &&
          singleLine(c.text.normalize("NFKC"))
            .toLowerCase()
            .includes(singleLine(item.excerpt.normalize("NFKC")).toLowerCase()),
      );
      if (c) {
        if (!allowed(c)) return false;
        addSource(c, origin);
        return true;
      }
    }
    // Only the captured observation may survive run retention. Never look it up
    // by the current run's citation number or download a replacement passage.
    const key = JSON.stringify([
      "observation",
      previousId ?? run.id,
      item.citationId,
      item.sourceUri,
      item.revision,
      item.retrievedAt,
      item.excerpt,
    ]);
    if (!evidence.has(key))
      evidence.set(key, {
        heading:
          "[" +
          item.citationId +
          "] " +
          singleLine(item.sourceName) +
          (previousId ? " · previous observation" : " · stored observation"),
        citationId: item.citationId,
        runId: previousId ?? run.id,
        markdown: [
          "Stored shortlist observation · " +
            label(item.evidenceLevel) +
            " · retrieved " +
            timestamp(item.retrievedAt),
          ...(item.revision ? ["Revision " + inline(item.revision)] : []),
          "Source " + locator(item.sourceUri),
          passage(item.excerpt),
        ].join("\n\n"),
      });
    return true;
  };

  const narrative: string[] = [];
  if (content) narrative.push(prose(content));
  else
    narrative.push(
      "Partial findings — this run has no completed final report.",
    );
  if (!workflow && run.shortlist) {
    const shortlist = run.shortlist;
    const rowText = (candidates: ShortlistCandidate[], previousId?: string) => {
      const lines: string[] = [];
      const describe = (item: ShortlistObservation) => {
        if (!trackObservation(item, previousId))
          return "Source unavailable in this notebook";
        const ref = previousId
          ? " (previous citation " + item.citationId + ")"
          : " [" + item.citationId + "]";
        return label(item.value) + ref;
      };
      for (const c of candidates) {
        lines.push("#### " + label(c.name), "Identity " + describe(c.identity));
        lines.push(
          c.fields
            .map(
              (f) =>
                "- " +
                label(fieldLabel(f)) +
                " · " +
                f.status +
                (f.observations.length
                  ? " · " + f.observations.map(describe).join(" / ")
                  : ""),
            )
            .join("\n"),
        );
      }
      return lines;
    };
    const current = rowText(shortlist.candidates);
    // The server-produced comparison already contains all current rows. Preserve
    // its text once; older or custom answers get the structured rows below them.
    const tabulated =
      shortlist.candidates.length > 0 &&
      shortlist.candidates.every(
        (c) =>
          content.includes(
            "### " + c.name + " [" + c.identity.citationId + "]",
          ) && c.fields.every((f) => content.includes("- " + f.key)),
      );
    if (current.length && !tabulated)
      narrative.push("### Verified comparison", ...current);
    if (shortlist.selectionNote && !content.includes(shortlist.selectionNote))
      narrative.push(prose(shortlist.selectionNote));
    const changes = shortlist.changes;
    if (changes) {
      const names = new Map(
        [...changes.previousCandidates, ...shortlist.candidates].map((c) => [
          c.id,
          c.name,
        ]),
      );
      const diff = [
        ...changes.added.map(
          (id) => "- New match · " + label(names.get(id) ?? id),
        ),
        ...changes.changed.map(
          (c) =>
            "- Changed · " +
            label(names.get(c.id) ?? c.id) +
            " · " +
            c.fields.map(label).join(", "),
        ),
        ...changes.unverified.map(
          (id) => "- Couldn’t verify · " + label(names.get(id) ?? id),
        ),
      ];
      narrative.push(
        "### Changes since the previous check",
        "Baseline run " + inline(changes.previousRunId),
        diff.join("\n") || "No material changes.",
      );
      if (changes.previousCandidates.length)
        narrative.push(
          "### Previous observations",
          ...rowText(changes.previousCandidates, changes.previousRunId),
        );
      if (changes.refreshedOutsideSelection?.length)
        narrative.push(
          "### Rechecked models outside the current shortlist",
          ...rowText(changes.refreshedOutsideSelection),
        );
    }
  }
  if (findings.length) narrative.push("### Agent findings", ...findings);
  if (specialists.length)
    narrative.push(
      "### Team",
      specialists
        .map(
          (a) =>
            "- " +
            label(a.name) +
            " · " +
            label(a.assignment) +
            " · " +
            a.status +
            (a.model ? " · " + inline(a.model) : ""),
        )
        .join("\n"),
    );
  const narrativeText = narrative.filter(Boolean).join("\n\n");
  const date = timestamp(workflow ? run.createdAt : run.startedAt);
  const header = [
    workflow || !run.title ? "## Research report" : "## " + label(run.title),
    ["Run " + inline(run.id), run.status, inline(run.connection.model), date]
      .filter(Boolean)
      .join(" · "),
  ];
  if (run.error) header.push("Run stopped · " + prose(run.error));
  const question = workflow ? run.prompt : run.sent.prompt;
  const body = [
    ...header,
    narrativeText,
    ...(question && (workflow || question !== run.title)
      ? ["### Research question", prose(question)]
      : []),
  ].join("\n\n");
  const sections = Array.from(evidence.values());
  const markdown = [
    body,
    "### Cited evidence",
    ...sections.flatMap((s) => [
      "#### " +
        s.heading.replace(
          /^(\[\d+\]) (.*)$/,
          (_, id: string, name: string) => id + " " + label(name),
        ),
      s.markdown,
    ]),
  ].join("\n\n");
  return { body, narrative: narrativeText, markdown, evidence: sections };
}

export function researchReportMarkdown(
  run: Run,
  options?: ResearchReportOptions | boolean,
) {
  return researchReportDocument(run, options).markdown;
}
export function agentReportMarkdown(
  run: AgentRun,
  options?: ResearchReportOptions,
) {
  return researchReportMarkdown(run, options);
}

export function saveResearchToNotes(
  notebook: Notebook,
  run: Run,
  sources: Source[],
  history?: readonly AgentRun[],
) {
  if (
    run.notebookId !== notebook.id ||
    run.status !== "completed" ||
    !run.answer.trim() ||
    notebook.savedResearchRuns?.includes(run.id)
  )
    return;
  const text = researchReportMarkdown(run, { sources, history });
  return {
    ...notebook,
    notes:
      notebook.notes.trimEnd() +
      (notebook.notes.trimEnd() ? "\n\n" : "") +
      text +
      "\n",
    notesUpdatedAt: Date.now(),
    savedResearchRuns: [...(notebook.savedResearchRuns ?? []), run.id],
  };
}
