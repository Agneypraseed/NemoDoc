import type { AgentRun } from "../agent-types";
import type { Notebook, Source } from "../types";
import type { WorkflowRun } from "../workspace-types";
import { citationReferences } from "./citations";
import { fieldLabel } from "./shortlist-view";
import type {
  ShortlistCandidate,
  ShortlistObservation,
  VerifiedShortlist,
} from "../shortlist-types";

/** A portable report includes only evidence actually cited in the saved text. */
export function researchReportMarkdown(
  run: WorkflowRun,
  includeFindings = false,
) {
  const content = run.status === "completed" ? run.answer : "";
  const findings =
    includeFindings || !content
      ? (run.researchTeam ?? [])
          .filter((a) => a.answer)
          .map((a) => `### ${a.name}\n\n${a.focus}\n\n${a.answer}`)
          .join("\n\n")
      : "";
  const evidence = [...run.citations, ...(run.webEvidence ?? [])];
  const cited = new Set(
    citationReferences([content, findings].join("\n"), evidence),
  );
  return [
    "## Research report",
    "",
    run.prompt,
    "",
    `Run: ${run.id} · ${run.status} · ${new Date(run.createdAt).toISOString()}`,
    ...(run.error ? ["", `Run stopped: ${run.error}`] : []),
    "",
    ...(content
      ? [content]
      : ["Partial findings — this run has no completed final report."]),
    ...(findings ? ["", "## Agent findings", "", findings] : []),
    "",
    "### Team",
    "",
    ...(run.researchTeam ?? []).map(
      (a) =>
        `- ${a.name}: ${a.focus} · ${a.status} · ${a.assignedModel || "model unknown"}`,
    ),
    "",
    "### Cited evidence",
    "",
    ...run.citations
      .filter((c) => cited.has(c.id))
      .map(
        (c) =>
          `- [${c.id}] ${c.sourceName}, page ${c.page}\n\n  > ${c.text.trim().replace(/\r?\n/g, "\n  > ")}`,
      ),
    ...(run.webEvidence ?? [])
      .filter((c) => cited.has(c.id))
      .map(
        (c) =>
          `- [${c.id}] ${c.title}: ${c.url} (retrieved ${new Date(c.retrievedAt).toISOString()})\n\n  > ${c.text.trim().replace(/\r?\n/g, "\n  > ")}`,
      ),
  ].join("\n");
}

export function saveResearchToNotes(
  notebook: Notebook,
  run: WorkflowRun | AgentRun,
  sources: Source[],
) {
  if (
    run.notebookId !== notebook.id ||
    run.status !== "completed" ||
    !run.answer.trim() ||
    notebook.savedResearchRuns?.includes(run.id)
  )
    return;
  // Removed/local-mismatched pages must not appear as supporting notebook evidence.
  const scoped = {
    ...run,
    citations: run.citations.filter((c) =>
      sources.some(
        (s) =>
          s.notebookId === notebook.id &&
          s.id === c.sourceId &&
          c.page >= 1 &&
          !!s.pages[c.page - 1],
      ),
    ),
  };
  const text =
    "workflow" in scoped
      ? researchReportMarkdown(scoped)
      : agentReportMarkdown({
          ...run,
          citations: run.citations.filter(
            (c) =>
              ("kind" in c && !!c.kind) ||
              scoped.citations.some((valid) => valid.id === c.id),
          ),
        } as AgentRun);
  return {
    ...notebook,
    notes: `${notebook.notes.trimEnd()}${notebook.notes.trimEnd() ? "\n\n" : ""}${text}\n`,
    notesUpdatedAt: Date.now(),
    savedResearchRuns: [...(notebook.savedResearchRuns ?? []), run.id],
  };
}

export function agentReportMarkdown(run: AgentRun) {
  const cited = new Set(citationReferences(run.answer, run.citations));
  return [
    "## Research report",
    "",
    run.sent.prompt,
    "",
    `Run: ${run.id} / ${run.status} / ${run.connection.model}`,
    "",
    ...(run.shortlist ? shortlistMarkdown(run.shortlist) : [run.answer]),
    ...(run.shortlist
      ? (run.sourceActivity ?? [])
          .filter((s) => s.failures > 0)
          .map((s) => `Couldn’t verify all records from ${s.serverName}.`)
      : []),
    "",
    "### Cited evidence",
    "",
    ...run.citations
      .filter((c) => cited.has(c.id))
      .map(
        (c) =>
          `- [${c.id}] ${c.sourceName}${c.kind === "mcp" ? " · " + [c.sourceUri, c.evidenceLevel, c.revision, c.retrievedAt && new Date(c.retrievedAt).toISOString()].filter(Boolean).join(" · ") : c.kind === "web" ? `: ${c.url}` : c.kind === "file" ? " (text file)" : `, page ${c.page}`}\n\n  > ${c.text.trim().replace(/\r?\n/g, "\n  > ")}`,
      ),
  ].join("\n");
}

function shortlistMarkdown(shortlist: VerifiedShortlist) {
  const observation = (item: ShortlistObservation) => [
    `  - ${item.value} [${item.citationId}] · ${item.sourceName} · ${item.evidenceLevel}`,
    `    ${[item.sourceUri, item.revision, new Date(item.retrievedAt).toISOString()].filter(Boolean).join(" · ")}`,
    `    > ${item.excerpt.replace(/\r?\n/g, "\n    > ")}`,
  ];
  const rows = (candidates: ShortlistCandidate[]) =>
    candidates.flatMap((c) => [
      "",
      `#### ${c.name}`,
      ...observation(c.identity),
      ...c.fields.flatMap((f) => [
        `- ${fieldLabel(f)} · ${f.status}`,
        ...f.observations.flatMap(observation),
      ]),
    ]);
  const result = [
    "",
    "### Verified comparison",
    ...(shortlist.selectionNote ? [shortlist.selectionNote] : []),
    ...rows(shortlist.candidates),
  ];
  const changes = shortlist.changes;
  if (changes) {
    const names = new Map(
      [...changes.previousCandidates, ...shortlist.candidates].map((c) => [
        c.id,
        c.name,
      ]),
    );
    result.push(
      "",
      "### Changes since the previous check",
      ...changes.added.map((id) => `- New match · ${names.get(id) ?? id}`),
      ...changes.changed.map(
        (c) =>
          `- Changed · ${names.get(c.id) ?? c.id} · ${c.fields.join(", ")}`,
      ),
      ...changes.unverified.map(
        (id) => `- Couldn’t verify · ${names.get(id) ?? id}`,
      ),
    );
    if (
      !changes.added.length &&
      !changes.changed.length &&
      !changes.unverified.length
    )
      result.push("No material changes.");
    if (changes.previousCandidates.length)
      result.push(
        "",
        "### Previous observations",
        ...rows(changes.previousCandidates),
      );
    if (changes.refreshedOutsideSelection?.length)
      result.push(
        "",
        "### Rechecked models outside the current shortlist",
        ...rows(changes.refreshedOutsideSelection),
      );
  }
  return result;
}
