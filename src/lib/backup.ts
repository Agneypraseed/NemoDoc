import { pdfQuestionsSchema } from "./pdf-questions";
import { localQuizAttemptSchema } from "../study-progress-types";
import JSZip from "jszip";
import { readZipEntry } from "./zip-entry";
import { z } from "zod";
import type {
  Annotation,
  Message,
  Notebook,
  Source,
  StudyArtifact,
} from "../types";

export interface LibraryBackup {
  notebooks: Notebook[];
  sources: Source[];
  annotations: Annotation[];
  artifacts: StudyArtifact[];
}
const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
const MAX_LIBRARY_BYTES = 500 * 1024 * 1024;
const MAX_MANIFEST_CHARACTERS = 50_000_000;
// A UTF-16 code unit can require up to three UTF-8 bytes in legacy manifests.
const MAX_MANIFEST_BYTES = MAX_MANIFEST_CHARACTERS * 3;
const coordinate = z.number().min(0).max(1);
const rect = z.object({
  x: coordinate,
  y: coordinate,
  width: coordinate,
  height: coordinate,
});
const citation = z.object({
  id: z.number().int().positive(),
  sourceId: z.string(),
  sourceName: z.string(),
  page: z.number().int().positive(),
  text: z.string(),
});
const message = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  citations: z.array(citation).optional(),
  showPages: z.boolean().optional(),
  savedToNotes: z.boolean().optional(),
  savedAt: z.number().nonnegative().optional(),
  editedAt: z.number().nonnegative().optional(),
  savedNoteText: z.string().optional(),
  incomplete: z.boolean().optional(),
  error: z.string().optional(),
  cancelled: z.boolean().optional(),
  originalPrompt: z.string().max(8000).optional(),
});
const manifest = z.object({
  version: z.literal(1),
  notebooks: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        description: z.string(),
        createdAt: z.number(),
        notes: z.string(),
        notesUpdatedAt: z.number().nonnegative().optional(),
        quizAttempts: z.array(localQuizAttemptSchema).max(10000).optional(),
        savedResearchRuns: z.array(z.string().max(100)).max(10000).optional(),
        messages: z.array(message),
        passageNotes: z
          .array(
            z.object({
              id: z.string(),
              sourceId: z.string(),
              page: z.number().int().positive(),
              quote: z.string(),
              rects: z.array(rect),
              question: z.string(),
              answerMode: z.enum(["quick", "deep"]),
              model: z.string(),
              messages: z.array(message),
              createdAt: z.number(),
              collapsed: z.boolean().optional(),
              active: z.boolean().optional(),
              topic: z.boolean().optional(),
              card: z
                .object({
                  x: z.number().optional(),
                  y: z.number().optional(),
                  width: z.number().positive().optional(),
                  height: z.number().positive().optional(),
                })
                .optional(),
            }),
          )
          .optional(),
      }),
    )
    .max(1000),
  sources: z
    .array(
      z.object({
        id: z.string(),
        notebookId: z.string(),
        name: z.string(),
        kind: z.enum(["pdf", "pptx"]),
        pages: z.array(z.string()).max(500),
        suggestedQuestions: pdfQuestionsSchema.optional(),
        sectionSummaries: z
          .record(
            z.string().regex(/^[1-9]\d{0,2}-[1-9]\d{0,2}$/),
            z.string().trim().min(1).max(320),
          )
          .optional(),
        sectionQuestions: z
          .record(
            z.string().regex(/^[1-9]\d{0,2}-[1-9]\d{0,2}$/),
            pdfQuestionsSchema,
          )
          .optional(),
        size: z.number(),
        createdAt: z.number(),
        path: z.string().regex(/^sources\/\d+\.(pdf|pptx)$/),
        bookmarks: z.array(z.number().int().positive()).optional(),
        readingState: z
          .object({
            page: z.number().int().positive(),
            mode: z.enum(["vertical", "horizontal", "book"]),
            zoom: z.number().min(50).max(200),
            fraction: coordinate,
          })
          .optional(),
        ocr: z
          .record(
            z.string(),
            z.object({
              text: z.string(),
              regions: z.array(rect.extend({ text: z.string() })),
            }),
          )
          .optional(),
        slides: z
          .array(
            z.object({
              width: z.number().positive(),
              height: z.number().positive(),
              elements: z.array(
                z.object({
                  kind: z.enum(["text", "image"]),
                  x: z.number(),
                  y: z.number(),
                  width: z.number(),
                  height: z.number(),
                  text: z.string().optional(),
                  image: z
                    .string()
                    .regex(
                      /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/,
                    )
                    .optional(),
                  fontSize: z.number().optional(),
                  bold: z.boolean().optional(),
                  color: z.string().optional(),
                }),
              ),
            }),
          )
          .optional(),
        pageAspects: z
          .array(z.number().positive().max(100))
          .max(500)
          .optional(),
      }),
    )
    .max(1000),
  annotations: z.array(
    z.object({
      id: z.string(),
      sourceId: z.string(),
      page: z.number().int().positive(),
      quote: z.string(),
      note: z.string(),
      color: z.enum(["yellow", "mint", "lavender"]),
      rects: z.array(rect),
      createdAt: z.number(),
      kind: z
        .enum(["highlight", "underline", "pen", "sticky", "area"])
        .optional(),
      points: z.array(z.object({ x: coordinate, y: coordinate })).optional(),
      tags: z.array(z.string()).optional(),
    }),
  ),
  artifacts: z
    .array(
      z.object({
        id: z.string(),
        notebookId: z.string(),
        kind: z.enum(["flashcards", "quiz", "guide", "mindmap"]),
        title: z.string(),
        content: z.string(),
        createdAt: z.number(),
        citations: z.array(citation),
        items: z.array(
          z.object({
            question: z.string(),
            answer: z.string(),
            choices: z.array(z.string()).optional(),
            correct: z.number().int().nonnegative().optional(),
            citationIds: z.array(z.number()),
          }),
        ),
        focusQuestions: z.array(z.string().max(4000)).max(10).optional(),
        nodes: z
          .array(
            z.object({
              id: z.string(),
              label: z.string(),
              parentId: z.string().optional(),
              citationIds: z.array(z.number()),
            }),
          )
          .optional(),
      }),
    )
    .default([]),
});

function validateReferences(data: z.infer<typeof manifest>) {
  const notebooks = new Set(data.notebooks.map((item) => item.id));
  const sources = new Map(data.sources.map((item) => [item.id, item]));
  const artifactOwners = new Map(
    data.artifacts.map((item) => [item.id, item.notebookId]),
  );
  if (
    notebooks.size !== data.notebooks.length ||
    sources.size !== data.sources.length
  )
    throw new Error("This backup contains duplicate IDs.");
  for (const source of data.sources)
    if (!notebooks.has(source.notebookId))
      throw new Error("A source has no notebook in this backup.");
  for (const a of data.annotations) {
    const source = sources.get(a.sourceId);
    if (!source || a.page > source.pages.length)
      throw new Error("An annotation refers to a missing page.");
  }
  for (const notebook of data.notebooks)
    for (const attempt of notebook.quizAttempts ?? []) {
      if (
        attempt.notebookId !== notebook.id ||
        (artifactOwners.get(attempt.artifactId) ?? notebook.id) !==
          notebook.id ||
        attempt.answers.some((a) =>
          a.references.some(
            (r) =>
              (sources.get(r.sourceId)?.notebookId ?? notebook.id) !==
              notebook.id,
          ),
        )
      )
        throw new Error("Quiz history refers to another notebook.");
    }
  if (artifactOwners.size !== data.artifacts.length)
    throw new Error("This backup contains duplicate study IDs.");
  for (const notebook of data.notebooks)
    for (const note of notebook.passageNotes ?? []) {
      const source = sources.get(note.sourceId);
      if (
        !source ||
        source.notebookId !== notebook.id ||
        note.page > source.pages.length
      )
        throw new Error("A passage note refers to a missing page.");
    }
  for (const a of data.artifacts)
    if (!notebooks.has(a.notebookId))
      throw new Error("A study artifact has no notebook.");
}

export async function createBackup(library: LibraryBackup): Promise<Blob> {
  let total = 0;
  const sources = library.sources.map(({ blob, ...meta }, index) => {
    total += blob.size;
    if (blob.size > MAX_SOURCE_BYTES || total > MAX_LIBRARY_BYTES)
      throw new Error(
        "The notebook exceeds the 50 MB per source or 500 MB total backup limit.",
      );
    return { ...meta, path: `sources/${index}.${meta.kind}` };
  });
  const data = manifest.safeParse({ version: 1, ...library, sources });
  if (!data.success)
    throw new Error(
      "This notebook exceeds the supported backup limits or contains invalid data.",
    );
  validateReferences(data.data);
  const text = JSON.stringify(data.data);
  if (text.length > MAX_MANIFEST_CHARACTERS)
    throw new Error(
      "The notebook metadata exceeds the 50 million character backup limit.",
    );
  const raw = new TextEncoder().encode(text);
  const zip = new JSZip();
  for (const [index, source] of library.sources.entries())
    zip.file(sources[index].path, await source.blob.arrayBuffer());
  zip.file("notebook.json", raw);
  const stream = zip.generateInternalStream({
    type: "uint8array",
    compression: "DEFLATE",
  });
  const chunks: BlobPart[] = [];
  let size = 0;
  await new Promise<void>((resolve, reject) => {
    let failed = false;
    stream.on("data", (chunk) => {
      if (failed) return;
      size += chunk.byteLength;
      if (size > MAX_ARCHIVE_BYTES) {
        failed = true;
        stream.pause();
        chunks.length = 0;
        reject(
          new Error(
            "The compressed backup exceeds 250 MB. Back up a smaller notebook.",
          ),
        );
        return;
      }
      chunks.push(new Uint8Array(chunk));
    });
    stream.on("end", resolve);
    stream.on("error", reject);
    stream.resume();
  });
  return new Blob(chunks, { type: "application/zip" });
}

export async function readBackup(file: Blob): Promise<LibraryBackup> {
  if (file.size > MAX_ARCHIVE_BYTES)
    throw new Error("Choose a backup smaller than 250 MB.");
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const entry = zip.file("notebook.json");
  if (!entry) throw new Error("This is not a NemoDoc backup.");
  const raw = new TextDecoder().decode(
    await readZipEntry(
      entry,
      MAX_MANIFEST_BYTES,
      "The backup manifest is too large.",
    ),
  );
  if (raw.length > MAX_MANIFEST_CHARACTERS)
    throw new Error("The backup manifest is too large.");
  const parsed = manifest.safeParse(JSON.parse(raw));
  if (!parsed.success)
    throw new Error("This backup has invalid or unsupported notebook data.");
  const data = parsed.data;
  validateReferences(data);
  const notebookIds = new Map(
    data.notebooks.map((n) => [n.id, crypto.randomUUID()]),
  );
  const sourceIds = new Map(
    data.sources.map((s) => [s.id, crypto.randomUUID()]),
  );
  const artifactIds = new Map(
    data.artifacts.map((a) => [a.id, crypto.randomUUID()]),
  );
  const messageIds = new Map<string, string>();
  const remapMessageId = (notebookId: string, messageId: string) => {
    const key = JSON.stringify([notebookId, messageId]);
    if (!messageIds.has(key)) messageIds.set(key, crypto.randomUUID());
    return messageIds.get(key)!;
  };
  const remapCitation = (
    c: (typeof data.artifacts)[number]["citations"][number],
  ) => ({
    ...c,
    sourceId:
      sourceIds.get(c.sourceId) ??
      (c.sourceId.startsWith("notes:") && notebookIds.has(c.sourceId.slice(6))
        ? "notes:" + notebookIds.get(c.sourceId.slice(6))
        : c.sourceId),
  });
  let total = 0;
  const sources: Source[] = [];
  for (const source of data.sources) {
    const fileEntry = zip.file(source.path);
    if (!fileEntry)
      throw new Error(`The original file for ${source.name} is missing.`);
    const bytes = await readZipEntry(
      fileEntry,
      Math.min(MAX_SOURCE_BYTES, MAX_LIBRARY_BYTES - total),
      "The expanded backup exceeds the library restore limit.",
    );
    total += bytes.length;
    const { path, ...meta } = source;
    sources.push({
      ...meta,
      id: sourceIds.get(source.id)!,
      notebookId: notebookIds.get(source.notebookId)!,
      blob: new Blob([new Uint8Array(bytes)], {
        type:
          source.kind === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      }),
    });
  }
  const remapMessage = (notebookId: string, value: Message): Message => ({
    ...value,
    id: remapMessageId(notebookId, value.id),
    citations: value.citations?.map(remapCitation),
  });
  return {
    notebooks: data.notebooks.map((n) => ({
      ...n,
      id: notebookIds.get(n.id)!,
      title: n.title + " (restored)",
      quizAttempts: n.quizAttempts?.map((a) => ({
        ...a,
        id: crypto.randomUUID(),
        notebookId: notebookIds.get(n.id)!,
        artifactId: artifactIds.get(a.artifactId) ?? a.artifactId,
        answers: a.answers.map((answer) => ({
          ...answer,
          references: answer.references.flatMap((r) =>
            sourceIds.has(r.sourceId)
              ? [{ ...r, sourceId: sourceIds.get(r.sourceId)! }]
              : [],
          ),
        })),
      })),
      messages: n.messages.map((message) => remapMessage(n.id, message)),
      passageNotes: n.passageNotes?.map((note) => ({
        ...note,
        id: crypto.randomUUID(),
        sourceId: sourceIds.get(note.sourceId)!,
        messages: note.messages.map((message) => remapMessage(n.id, message)),
      })),
    })),
    sources,
    annotations: data.annotations.map((a) => ({
      ...a,
      id: crypto.randomUUID(),
      sourceId: sourceIds.get(a.sourceId)!,
    })),
    artifacts: data.artifacts.map((a) => ({
      ...a,
      id: artifactIds.get(a.id)!,
      notebookId: notebookIds.get(a.notebookId)!,
      citations: a.citations.map(remapCitation),
    })),
  };
}
