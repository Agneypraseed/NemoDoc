import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFArray, degrees } from "pdf-lib";
import JSZip from "jszip";
import { createBackup, readBackup } from "../src/lib/backup.ts";
import { exportAnnotatedPdf } from "../src/lib/pdf-export.ts";
import type { Source, Annotation } from "../src/types.ts";

async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 800]);
  pdf.addPage([600, 800]).setRotation(degrees(90));
  const blob = new Blob([new Uint8Array(await pdf.save())], {
    type: "application/pdf",
  });
  const source: Source = {
    id: "s",
    notebookId: "n",
    name: "Paper.pdf",
    kind: "pdf",
    blob,
    pages: ["first", "second"],
    size: blob.size,
    createdAt: 1,
    bookmarks: [2],
    sectionSummaries: { "1-1": "The opening page introduces the topic." },
    sectionQuestions: {
      "1-1": [
        "What is first?",
        "Why start here?",
        "What comes next?",
        "How does it work?",
        "Who wrote it?",
      ],
    },
    readingState: { page: 2, mode: "book", zoom: 110, fraction: 0.2 },
  };
  const annotation: Annotation = {
    id: "a",
    sourceId: "s",
    page: 2,
    quote: "A passage",
    note: "日本語 🧠",
    color: "mint",
    kind: "underline",
    rects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.03 }],
    createdAt: 1,
    tags: ["important"],
  };
  return { source, annotation };
}
test("complete backup round-trip restores originals, reading preferences, annotations, and conversations with fresh IDs", async () => {
  const { source, annotation } = await fixture();
  const backup = await createBackup({
    notebooks: [
      {
        id: "n",
        title: "Research",
        description: "",
        notes: "Keep this.",
        messages: [
          {
            id: "pq",
            role: "user",
            content: "Explain the basis definition concisely.",
            originalPrompt: "Could you explain what a basis is?",
          },
          {
            id: "pa",
            role: "assistant",
            content: "Answer [1]",
            savedToNotes: true,
            citations: [
              {
                id: 1,
                sourceId: "s",
                sourceName: "Paper.pdf",
                page: 2,
                text: "first",
              },
            ],
          },
        ],
        createdAt: 1,
        passageNotes: [
          {
            id: "passage",
            sourceId: "s",
            page: 2,
            quote: "A passage",
            rects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.03 }],
            question: "What does this mean?",
            answerMode: "quick",
            model: "nvidia/nemotron-3-nano-30b-a3b",
            messages: [
              {
                id: "pq",
                role: "user",
                content: "Explain the basis definition concisely.",
                originalPrompt: "Could you explain what a basis is?",
              },
              {
                id: "pa",
                role: "assistant",
                content: "It means this [1]",
                citations: [
                  {
                    id: 1,
                    sourceId: "s",
                    sourceName: "Paper.pdf",
                    page: 2,
                    text: "A passage",
                  },
                ],
                savedToNotes: true,
              },
            ],
            createdAt: 2,
            active: true,
            topic: true,
            card: { x: 40, y: 50, width: 420, height: 500 },
          },
        ],
      },
    ],
    sources: [source],
    annotations: [annotation],
    artifacts: [
      {
        id: "cards",
        notebookId: "n",
        kind: "flashcards",
        title: "Review",
        content: "",
        createdAt: 1,
        items: [
          { question: "What matters?", answer: "Attention", citationIds: [1] },
        ],
        citations: [
          {
            id: 1,
            sourceId: "s",
            sourceName: "Paper.pdf",
            page: 2,
            text: "second",
          },
        ],
      },
    ],
  });
  const restored = await readBackup(backup);
  assert.notEqual(restored.notebooks[0].id, "n");
  assert.equal(restored.sources[0].notebookId, restored.notebooks[0].id);
  assert.equal(restored.annotations[0].sourceId, restored.sources[0].id);
  assert.equal(
    restored.notebooks[0].messages[1].citations?.[0].sourceId,
    restored.sources[0].id,
  );
  assert.equal(restored.notebooks[0].messages[1].savedToNotes, true);
  assert.equal(
    restored.notebooks[0].messages[0].originalPrompt,
    "Could you explain what a basis is?",
  );
  const passage = restored.notebooks[0].passageNotes![0];
  assert.equal(passage.messages[0].id, restored.notebooks[0].messages[0].id);
  assert.equal(passage.messages[1].id, restored.notebooks[0].messages[1].id);
  assert.notEqual(passage.id, "passage");
  assert.equal(passage.sourceId, restored.sources[0].id);
  assert.equal(
    passage.messages[1].citations?.[0].sourceId,
    restored.sources[0].id,
  );
  assert.equal(passage.messages[1].savedToNotes, true);
  assert.equal(
    passage.messages[0].originalPrompt,
    "Could you explain what a basis is?",
  );
  assert.equal(passage.topic, true);
  assert.deepEqual(passage.card, { x: 40, y: 50, width: 420, height: 500 });
  assert.equal(restored.annotations[0].note, annotation.note);
  assert.deepEqual(restored.sources[0].readingState, source.readingState);
  assert.deepEqual(
    restored.sources[0].sectionSummaries,
    source.sectionSummaries,
  );
  assert.deepEqual(
    restored.sources[0].sectionQuestions,
    source.sectionQuestions,
  );
  assert.equal(restored.artifacts[0].notebookId, restored.notebooks[0].id);
  assert.equal(
    restored.artifacts[0].citations[0].sourceId,
    restored.sources[0].id,
  );
  assert.notEqual(restored.artifacts[0].id, "cards");
  assert.deepEqual(
    new Uint8Array(await restored.sources[0].blob.arrayBuffer()),
    new Uint8Array(await source.blob.arrayBuffer()),
  );
});
test("invalid backups fail without partial restore data", async () => {
  const zip = new JSZip();
  zip.file("notebook.json", JSON.stringify({ version: 99 }));
  await assert.rejects(
    readBackup(
      new Blob([
        new Uint8Array(await zip.generateAsync({ type: "uint8array" })),
      ]),
    ),
    /invalid|unsupported/,
  );
});
test("backup exports reject data the restore schema cannot accept", async () => {
  const { source } = await fixture();
  const library = {
    notebooks: [
      {
        id: "n",
        title: "Title",
        description: "",
        createdAt: 1,
        notes: "",
        messages: [],
      },
    ],
    sources: [source],
    annotations: [],
    artifacts: [],
  };
  const oversized = new Blob();
  Object.defineProperty(oversized, "size", { value: 50 * 1024 * 1024 + 1 });
  await assert.rejects(
    createBackup({ ...library, sources: [{ ...source, blob: oversized }] }),
    /50 MB/,
  );
  await assert.rejects(
    createBackup({
      ...library,
      sources: Array.from({ length: 1001 }, (_, index) => ({
        ...source,
        id: String(index),
      })),
    }),
    /backup limits/,
  );
  await assert.rejects(
    createBackup({
      ...library,
      annotations: [
        {
          id: "orphan",
          sourceId: "missing",
          page: 1,
          quote: "",
          note: "",
          color: "mint",
          rects: [],
          createdAt: 1,
        },
      ],
    }),
    /missing page/,
  );
  library.notebooks[0].title = "A".repeat(1000);
  const restored = await readBackup(await createBackup(library));
  const twice = await readBackup(await createBackup(restored));
  assert.equal(
    twice.notebooks[0].title,
    library.notebooks[0].title + " (restored) (restored)",
  );
});
test("legacy Unicode manifests keep the original character-based size allowance", async () => {
  const notes = "学".repeat(16_700_000);
  const library = {
    notebooks: [
      {
        id: "unicode",
        title: "Unicode",
        description: "",
        createdAt: 1,
        notes,
        messages: [],
      },
    ],
    sources: [],
    annotations: [],
    artifacts: [],
  };
  const restored = await readBackup(await createBackup(library));
  assert.equal(restored.notebooks[0].notes, notes);
});
test("note-based study citations keep their snapshot and follow the restored notebook ID", async () => {
  const backup = await createBackup({
    notebooks: [
      {
        id: "notes-book",
        title: "Study",
        description: "",
        notes: "Current notes",
        messages: [],
        createdAt: 1,
      },
    ],
    sources: [],
    annotations: [],
    artifacts: [
      {
        id: "guide",
        notebookId: "notes-book",
        kind: "guide",
        title: "Review",
        content: "Use spaced practice. [1]",
        items: [],
        createdAt: 1,
        citations: [
          {
            id: 1,
            sourceId: "notes:notes-book",
            sourceName: "Notebook notes",
            page: 1,
            text: "The earlier approved note snapshot",
          },
        ],
      },
    ],
  });
  const restored = await readBackup(backup);
  assert.equal(
    restored.artifacts[0].citations[0].sourceId,
    "notes:" + restored.notebooks[0].id,
  );
  assert.equal(
    restored.artifacts[0].citations[0].text,
    "The earlier approved note snapshot",
  );
  assert.equal(restored.notebooks[0].notes, "Current notes");
});
test("export preserves page rotation and stores Unicode comments as PDF annotations", async () => {
  const { source, annotation } = await fixture();
  const output = await exportAnnotatedPdf(source, [
    annotation,
    {
      ...annotation,
      id: "pen",
      kind: "pen",
      points: [
        { x: 0.1, y: 0.3 },
        { x: 0.3, y: 0.4 },
      ],
    },
  ]);
  const pdf = await PDFDocument.load(await output.arrayBuffer());
  assert.equal(pdf.getPageCount(), 2);
  assert.equal(pdf.getPage(1).getRotation().angle, 90);
  const annotations = pdf
    .getPage(1)
    .node.lookup(PDFName.of("Annots"), PDFArray);
  assert.equal(annotations.size(), 2);
  assert.match(String(pdf.context.lookup(annotations.get(0))), /Contents/);
});
