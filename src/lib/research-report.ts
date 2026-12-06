import type { AgentCitation, AgentRun } from "../agent-types";
import type {
  ShortlistCandidate,
  ShortlistObservation,
} from "../shortlist-types";
import type { Notebook, Source } from "../types";
import type { QueryEvidence, WorkflowRun } from "../workspace-types";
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
type Receipt =
  | {
      type: "source";
      origin: Run;
      citation: AgentCitation;
      publishedAt?: string;
    }
  | { type: "query"; item: QueryEvidence; records: QueryEvidence["records"] }
  | { type: "observation"; item: ShortlistObservation; previousId?: string };

const join = (
  parts: readonly (string | false | undefined)[],
  separator = "\n\n",
) => parts.filter(Boolean).join(separator);
const detail = (parts: readonly (string | false | undefined)[]) =>
  join(parts, " · ");
const evidenceSection = (
  citationId: number,
  runId: string,
  name: string,
  sections: readonly (string | false | undefined)[],
): ResearchReportEvidence => ({
  heading: `[${citationId}] ${name}`,
  citationId,
  runId,
  markdown: join(sections),
});
const sourcePageLabel = {
  notes: ["Notebook notes snapshot", "Chunk"],
  pptx: ["Notebook slide", "Slide"],
  pdf: ["Notebook document", "Page"],
} as const;
const externalSourceLabel = { file: "Local text file", web: "Public web page" };
const citationUri = ({ sourceId, sourceUri, url, page }: AgentCitation) =>
  sourceUri ??
  url ??
  `nemodoc:source/${encodeURIComponent(sourceId)}?page=${page}`;
const matchingText = (text: string) =>
  singleLine(text.normalize("NFKC")).toLowerCase();

export function researchReportDocument(
  run: Run,
  { sources, history = [] }: ResearchReportOptions = {},
): ResearchReportDocument {
  const isWorkflow = "workflow" in run;
  const workflow = isWorkflow ? run : undefined;
  const personal = isWorkflow ? undefined : run;
  const noteSource = `notes:${run.notebookId}`;
  const scopedSources = sources?.filter(
    (source) => source.notebookId === run.notebookId,
  );
  const findSource = (id: string) =>
    scopedSources?.find((source) => source.id === id);
  const localPage = (id: string, page: number) =>
    id.startsWith("notes:")
      ? id === noteSource && Number.isInteger(page) && page > 0
      : !scopedSources ||
        (Number.isInteger(page) &&
          page >= 1 &&
          !!findSource(id)?.pages[page - 1]);
  const allowed = (citation: AgentCitation) =>
    !!citation.kind || localPage(citation.sourceId, citation.page);
  const availableObservation = (item: ShortlistObservation) => {
    if (!item.sourceUri.startsWith("nemodoc:source/")) return true;
    const url = URL.parse(item.sourceUri);
    if (!url) return false;
    try {
      const id = decodeURIComponent(url.pathname.slice("source/".length));
      return (
        id.startsWith("file:") ||
        localPage(id, Number(url.searchParams.get("page")))
      );
    } catch {
      return false;
    }
  };
  const receiptKey = (runId: string, id: number) => JSON.stringify([runId, id]);
  const receipts = new Map<string, Receipt>();
  const addCitation = (origin: Run, citation: AgentCitation) => {
    const key = receiptKey(origin.id, citation.id);
    receipts.set(
      key,
      receipts.get(key) ?? { type: "source", origin, citation },
    );
  };
  const citations = run.citations.filter(allowed);
  const web = workflow?.webEvidence ?? [];
  const queries = workflow?.evidence ?? [];
  const refs = [
    ...citations.map((citation) => ({
      id: citation.id,
      page: citation.kind ? undefined : citation.page,
    })),
    ...web,
    ...queries,
  ];
  const completed = (answer: string | undefined, status: string) =>
    status === "completed" ? visibleAnswer(answer ?? "").trim() : "";
  const content = completed(run.answer, run.status);
  const specialists =
    workflow?.researchTeam?.map((agent) => ({
      ...agent,
      assignment: agent.focus,
      model: agent.returnedModel ?? agent.assignedModel,
    })) ??
    personal?.agents ??
    [];
  const used = new Set<number>();
  const cite = (text: string, grants?: readonly number[]) => {
    const prose = mapMarkdownProse(
      text,
      (part) => part,
      () => " ",
    );
    for (const id of citationReferences(prose, refs))
      if (!grants || grants.includes(id)) used.add(id);
  };
  cite(content);
  const findings = specialists.flatMap((agent) => {
    const answer = completed(agent.answer, agent.status);
    cite(answer, agent.citationIds);
    return answer && answer !== content
      ? [`#### ${label(agent.name)}`, prose(answer)]
      : [];
  });
  for (const citation of citations)
    if (used.has(citation.id)) addCitation(run, citation);
  for (const { id, title, url, retrievedAt, text, publishedAt } of web)
    if (used.has(id)) {
      receipts.set(receiptKey(run.id, id), {
        type: "source",
        origin: run,
        publishedAt,
        citation: {
          kind: "web",
          id,
          page: 1,
          sourceId: url,
          sourceName: title,
          url,
          retrievedAt,
          text,
        },
      });
    }
  for (const item of queries) {
    if (!used.has(item.id)) continue;
    // Historical query results can include a source removed since the run.
    const records = item.records.filter(
      ({ notebookId, sourceId }) =>
        (!notebookId || notebookId === run.notebookId) &&
        (!scopedSources ||
          typeof sourceId !== "string" ||
          sourceId === noteSource ||
          !!findSource(sourceId)),
    );
    if (records.length || !item.records.length)
      receipts.set(receiptKey(run.id, item.id), {
        type: "query",
        item,
        records,
      });
  }

  const shortlist = personal?.shortlist;
  const baseline = shortlist?.changes?.previousRunId;
  // Citation IDs are scoped to a run. A degraded baseline may retain observations
  // from older runs, so check the evidence identity and excerpt as well.
  const previous =
    !personal || !baseline
      ? []
      : history
          .filter(
            (old) =>
              old.id !== personal.id &&
              old.notebookId === personal.notebookId &&
              old.taskId === personal.taskId &&
              old.startedAt <= personal.startedAt,
          )
          .sort(
            (a, b) => Number(b.id === baseline) - Number(a.id === baseline),
          );
  const describe = (item: ShortlistObservation, previousId?: string) => {
    const unavailable = "Source unavailable in this notebook";
    if (!availableObservation(item)) return unavailable;
    const excerpt = matchingText(item.excerpt);
    const ref = previousId
      ? `(previous citation ${item.citationId})`
      : `[${item.citationId}]`;
    const description = `${label(item.value)} ${ref}`;
    for (const origin of previousId ? previous : [run]) {
      const citation = origin.citations.find(
        (candidate) =>
          candidate.id === item.citationId &&
          citationUri(candidate) === item.sourceUri &&
          candidate.revision === item.revision &&
          (!previousId ||
            (candidate.retrievedAt ?? origin.startedAt) === item.retrievedAt) &&
          matchingText(candidate.text).includes(excerpt),
      );
      if (!citation) continue;
      if (!allowed(citation)) return unavailable;
      addCitation(origin, citation);
      return description;
    }
    const key = JSON.stringify([
      "observation",
      previousId ?? run.id,
      item.citationId,
      item.sourceUri,
      item.revision,
      item.retrievedAt,
      item.excerpt,
    ]);
    receipts.set(
      key,
      receipts.get(key) ?? { type: "observation", item, previousId },
    );
    return description;
  };
  const rows = (candidates: ShortlistCandidate[], previousId?: string) =>
    candidates.flatMap((candidate) => [
      `#### ${label(candidate.name)}`,
      `Identity ${describe(candidate.identity, previousId)}`,
      candidate.fields
        .map((field) =>
          detail([
            `- ${label(fieldLabel(field))}`,
            field.status,
            field.observations
              .map((item) => describe(item, previousId))
              .join(" / "),
          ]),
        )
        .join("\n"),
    ]);

  const narrative = [
    content
      ? prose(content)
      : "Partial findings — this run has no completed final report.",
  ];
  if (shortlist) {
    const current = rows(shortlist.candidates);
    // A server-produced comparison already contains all current rows.
    const tabulated = shortlist.candidates.every(
      (candidate) =>
        content.includes(
          `### ${candidate.name} [${candidate.identity.citationId}]`,
        ) && candidate.fields.every(({ key }) => content.includes(`- ${key}`)),
    );
    if (current.length && !tabulated)
      narrative.push("### Verified comparison", ...current);
    const { selectionNote, changes } = shortlist;
    if (selectionNote && !content.includes(selectionNote))
      narrative.push(prose(selectionNote));
    if (changes) {
      const names = new Map(
        [...changes.previousCandidates, ...shortlist.candidates].map(
          ({ id, name }) => [id, name],
        ),
      );
      const name = (id: string) => label(names.get(id) ?? id);
      const diff = [
        ...changes.added.map((id) => `- New match · ${name(id)}`),
        ...changes.changed.map(
          ({ id, fields }) =>
            `- Changed · ${name(id)} · ${fields.map(label).join(", ")}`,
        ),
        ...changes.unverified.map((id) => `- Couldn’t verify · ${name(id)}`),
      ];
      narrative.push(
        "### Changes since the previous check",
        `Baseline run ${inline(changes.previousRunId)}`,
        diff.join("\n") || "No material changes.",
      );
      if (changes.previousCandidates.length)
        narrative.push(
          "### Previous observations",
          ...rows(changes.previousCandidates, changes.previousRunId),
        );
      if (changes.refreshedOutsideSelection?.length)
        narrative.push(
          "### Rechecked models outside the current shortlist",
          ...rows(changes.refreshedOutsideSelection),
        );
    }
  }
  if (findings.length) narrative.push("### Agent findings", ...findings);
  if (specialists.length)
    narrative.push(
      "### Team",
      specialists
        .map(({ name, assignment, status, model }) =>
          detail([
            `- ${label(name)}`,
            label(assignment),
            status,
            model && inline(model),
          ]),
        )
        .join("\n"),
    );

  const formatReceipt = (receipt: Receipt): ResearchReportEvidence => {
    switch (receipt.type) {
      case "query": {
        const { item, records } = receipt;
        return evidenceSection(item.id, run.id, `Notebook ${item.kind} query`, [
          `Notebook query · ${label(item.backend)} · retrieved ${timestamp(item.at)}`,
          `Source ${inline(`nemodoc:query/${run.id}/${item.id}`)}`,
          item.truncated && "The stored query result was truncated.",
          passage(JSON.stringify(records, null, 2)),
        ]);
      }
      case "observation": {
        const { item, previousId } = receipt;
        const name = singleLine(item.sourceName);
        return evidenceSection(
          item.citationId,
          previousId ?? run.id,
          `${name} · ${previousId ? "previous" : "stored"} observation`,
          [
            `Stored shortlist observation · ${label(item.evidenceLevel)} · retrieved ${timestamp(item.retrievedAt)}`,
            item.revision && `Revision ${inline(item.revision)}`,
            `Source ${locator(item.sourceUri)}`,
            passage(item.excerpt),
          ],
        );
      }
      case "source": {
        const { citation, origin, publishedAt } = receipt;
        const {
          sourceId,
          sourceName,
          id,
          entityId,
          revision,
          retrievedAt,
          url,
          page,
          text,
          kind,
        } = citation;
        const [localLabel, unit] =
          sourcePageLabel[
            sourceId === noteSource
              ? "notes"
              : (findSource(sourceId)?.kind ?? "pdf")
          ];
        const source =
          kind === "mcp"
            ? detail(["MCP", citation.serverId, citation.evidenceLevel])
            : kind
              ? externalSourceLabel[kind]
              : localLabel;
        const retrieved = timestamp(retrievedAt);
        const created = timestamp(
          origin.startedAt ??
            ("createdAt" in origin ? origin.createdAt : undefined),
        );
        const time = retrieved
          ? `retrieved ${retrieved}`
          : `retrieval time not recorded${created ? `, run dated ${created}` : ""}`;
        const snapshot =
          !kind && "workflow" in origin && origin.snapshotRevision;
        const uri = citationUri(citation);
        const name = singleLine(sourceName);
        const heading =
          origin.id === run.id ? name : `${name} · previous run ${origin.id}`;
        return evidenceSection(id, origin.id, heading, [
          publishedAt && `Published ${label(publishedAt)}`,
          detail([
            label(source),
            !kind && `${unit} ${page}`,
            entityId && `Record ${inline(entityId)}`,
            revision
              ? `Revision ${inline(revision)}`
              : snapshot && `Notebook snapshot ${inline(snapshot)}`,
            time,
          ]),
          `Source ${locator(uri)}`,
          url && url !== uri && `URL ${locator(url)}`,
          sourceId !== uri && `Source ID ${inline(sourceId)}`,
          passage(text),
        ]);
      }
    }
  };
  const title = personal?.title;
  const date = timestamp(workflow?.createdAt ?? personal?.startedAt);
  const question = workflow?.prompt ?? personal?.sent.prompt;
  const narrativeText = join(narrative);
  const body = join([
    `## ${title ? label(title) : "Research report"}`,
    detail([
      `Run ${inline(run.id)}`,
      run.status,
      inline(run.connection.model),
      date,
    ]),
    run.error && `Run stopped · ${prose(run.error)}`,
    narrativeText,
    question && question !== title && "### Research question",
    question && question !== title && prose(question),
  ]);
  const evidence = [...receipts.values()].map(formatReceipt);
  const markdown = join([
    body,
    "### Cited evidence",
    ...evidence.flatMap(({ heading, markdown }) => [
      "#### " +
        heading.replace(
          /^(\[\d+\]) (.*)$/,
          (_, id: string, name: string) => `${id} ${label(name)}`,
        ),
      markdown,
    ]),
  ]);
  return { narrative: narrativeText, markdown, evidence };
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
  return {
    ...notebook,
    notes:
      join([
        notebook.notes.trimEnd(),
        researchReportDocument(run, { sources, history }).markdown,
      ]) + "\n",
    notesUpdatedAt: Date.now(),
    savedResearchRuns: [...(notebook.savedResearchRuns ?? []), run.id],
  };
}
