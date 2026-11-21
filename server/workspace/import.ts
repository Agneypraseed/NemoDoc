import { z } from "zod";
import { sharedSource } from "../../src/agent-types.ts";
import {
  snapshotSchema,
  quizAttemptSchema,
} from "../../src/workspace-types.ts";
import { JsonWorkspaceRepository } from "./repository.ts";
import { WorkspaceService } from "./service.ts";

/** Validate the entire file against current state before touching the target. */
export async function preflightWorkspaceImport(
  states: unknown,
  service: WorkspaceService,
) {
  const inputs = z
    .array(
      z.object({
        notebookId: z.string(),
        title: z.unknown(),
        sources: z.unknown(),
        notes: z.unknown(),
        attempts: z.array(z.unknown()).default([]),
      }),
    )
    .parse(states)
    .map(({ attempts, ...state }) => ({
      snapshot: snapshotSchema.parse({ ...state, consent: true }),
      attempts: attempts.map((attempt) =>
        quizAttemptSchema.parse({ ...(attempt as object), consent: true }),
      ),
    }));
  if (
    new Set(inputs.map(({ snapshot }) => snapshot.notebookId)).size !==
    inputs.length
  )
    throw new Error("Each notebook may appear only once in an import.");
  const preview = new JsonWorkspaceRepository();
  const validator = new WorkspaceService(preview, service.connections);
  for (const input of inputs) {
    const id = input.snapshot.notebookId;
    if (input.attempts.some((attempt) => attempt.notebookId !== id))
      throw new Error("Imported quiz attempts must belong to their notebook.");
    const current = await service.repository.read(id);
    await preview.transaction(id, (state) => Object.assign(state, current));
    await validator.snapshot(input.snapshot);
    for (const attempt of input.attempts)
      await validator.recordAttempt(attempt);
  }
  return inputs;
}

/** Explicit migration of already-approved legacy source snapshots; never reads browser data. */
export function legacySnapshots(raw: unknown) {
  const legacy = z
    .object({ version: z.literal(1), sources: z.array(sharedSource).max(1000) })
    .parse(raw);
  const ids = [...new Set(legacy.sources.map((s) => s.notebookId))];
  return ids.map((notebookId) => {
    const approved = legacy.sources.filter((s) => s.notebookId === notebookId);
    return snapshotSchema.parse({
      notebookId,
      title: `Imported notebook ${notebookId}`,
      consent: true,
      sources: approved
        .filter((s) => s.kind !== "notes")
        .map(({ id, name, pages }) => ({ id, name, pages })),
      notes: approved
        .filter((s) => s.kind === "notes")
        .map((s) => ({
          id: s.id,
          title: s.name,
          text: s.pages.join("\n\n"),
          kind: "notebook",
          tags: ["legacy-approved"],
          references: [],
        })),
    });
  });
}
