import { z } from "zod";
import { retrieve } from "../retrieval.ts";
import {
  notesQuerySchema,
  progressQuerySchema,
  reviewsQuerySchema,
  type WorkflowRun,
  type WorkspaceState,
  type QueryEvidence,
} from "../../src/workspace-types.ts";
import type { WorkspaceRepository } from "./repository.ts";
export const readSchemas = {
  query_notes: notesQuerySchema,
  query_quiz_progress: progressQuerySchema,
  query_review_tasks: reviewsQuerySchema,
  search_sources: z
    .object({ query: z.string().trim().min(1).max(2000) })
    .strict(),
  read_passage: z
    .object({
      sourceId: z.string().min(1).max(100),
      page: z.number().int().min(1).max(500),
    })
    .strict(),
};
export type ReadTool = keyof typeof readSchemas;
export const isReadTool = (name: string): name is ReadTool =>
  Object.hasOwn(readSchemas, name);

const commandFor = <Name extends ReadTool>(name: Name) =>
  z.object({ name: z.literal(name), input: readSchemas[name] });
const documentCommands = [
  commandFor("search_sources"),
  commandFor("read_passage"),
] as const;
const documentCommand = z.discriminatedUnion("name", documentCommands);
const readCommand = z.discriminatedUnion("name", [
  ...documentCommands,
  commandFor("query_notes"),
  commandFor("query_quiz_progress"),
  commandFor("query_review_tasks"),
]);
type DocumentCommand = z.infer<typeof documentCommand>;
type Candidate = Omit<WorkflowRun["citations"][number], "id">;
type DocumentRead = { summary: string } & (
  | { name: "search_sources"; citations: Candidate[] }
  | { name: "read_passage"; citations: [Candidate] }
);

export function researchReadCandidates(
  run: WorkflowRun,
  state: WorkspaceState,
  name: DocumentCommand["name"],
  input: unknown,
) {
  if (state.notebookId !== run.notebookId)
    throw new Error("Notebook evidence is outside this run's scope.");
  const command = documentCommand.parse({ name, input });
  const sources = selectedSources(run, state);
  if (sources.length !== run.sourceIds.length)
    throw new Error("A selected source is no longer approved.");
  if (
    command.name === "read_passage" &&
    !run.sourceIds.includes(command.input.sourceId)
  )
    throw new Error(
      "This page is outside the run's approved source selection.",
    );
  return readDocuments(sources, command);
}

const selectedSources = (run: WorkflowRun, state: WorkspaceState) =>
  state.sources.filter((source) => run.sourceIds.includes(source.id));

function readDocuments(
  sources: WorkspaceState["sources"],
  command: DocumentCommand,
): DocumentRead {
  if (command.name === "search_sources")
    return {
      name: command.name,
      citations: retrieve(sources, command.input.query, 6).map(
        ({ id: _id, ...citation }) => citation,
      ),
      summary: `Searched selected documents: ${command.input.query}`,
    };
  const { sourceId, page } = command.input;
  const source = sources.find((candidate) => candidate.id === sourceId);
  const body = source?.pages[page - 1];
  if (!source || !body?.trim())
    throw new Error(
      "This page is unavailable or outside the approved sources.",
    );
  return {
    name: command.name,
    citations: [
      {
        sourceId: source.id,
        sourceName: source.name,
        page,
        text: body.slice(0, 6000),
      },
    ],
    summary: `Read ${source.name}, page ${page}`,
  };
}

export async function executeReadTool(
  repository: WorkspaceRepository,
  run: WorkflowRun,
  state: WorkspaceState,
  name: ReadTool,
  input: unknown,
  now: number,
) {
  if (state.notebookId !== run.notebookId)
    throw new Error("Notebook evidence is outside this run's scope.");
  const command = readCommand.parse({ name, input });
  const args = command.input;
  if (command.name === "query_quiz_progress" && !run.includeProgress)
    throw new Error("Quiz progress was not authorized for this run.");
  if (
    "sourceId" in args &&
    args.sourceId &&
    !run.sourceIds.includes(args.sourceId)
  )
    throw new Error(
      `Source is outside this run's approved selection. Use an exact source ID from: ${run.sourceIds.join(", ")}. For query tools, omit sourceId to use all selected sources; never use a filename as an ID.`,
    );
  const nextId = () =>
    Math.max(
      0,
      ...run.citations.map((c) => c.id),
      ...run.evidence.map((e) => e.id),
    ) + 1;
  const addDocument = (c: Candidate) => {
    const existing = run.citations.find(
      (r) =>
        r.sourceId === c.sourceId && r.page === c.page && r.text === c.text,
    );
    if (existing) return existing;
    const citation = { ...c, id: nextId() };
    run.citations.push(citation);
    return citation;
  };
  const scope = { sourceIds: run.sourceIds, noteIds: run.noteIds };
  const recordQuery = (
    kind: QueryEvidence["kind"],
    rows: QueryEvidence["records"],
    limit = 50,
  ) => {
    const evidence: QueryEvidence = {
      id: nextId(),
      kind,
      filters: args,
      records: rows.slice(0, limit).map((row) =>
        typeof row.text === "string"
          ? {
              ...row,
              text: row.text.slice(0, 2000),
              textTruncated: row.text.length > 2000,
            }
          : row,
      ),
      backend: repository.kind,
      truncated: rows.length > limit,
      at: Date.now(),
    };
    run.evidence.push(evidence);
    return {
      output: evidence,
      summary: `${name}: ${evidence.records.length} records (${evidence.backend})${evidence.truncated ? "; more records available" : ""}`,
    };
  };
  switch (command.name) {
    case "query_notes":
      return recordQuery(
        "notes",
        await repository.queryNotes(run.notebookId, scope, command.input),
        command.input.limit,
      );
    case "query_quiz_progress":
      return recordQuery(
        "progress",
        await repository.queryProgress(
          run.notebookId,
          scope,
          command.input.sourceId,
        ),
      );
    case "query_review_tasks":
      return recordQuery(
        "reviews",
        await repository.queryReviews(
          run.notebookId,
          command.input.status,
          now,
        ),
      );
    case "search_sources":
    case "read_passage": {
      const read = readDocuments(selectedSources(run, state), command);
      return {
        summary: read.summary,
        output:
          read.name === "search_sources"
            ? read.citations.map(addDocument)
            : addDocument(read.citations[0]),
      };
    }
  }
}
