import { openDB } from "idb";
import type { Annotation, Notebook, Source, StudyArtifact } from "../types";
import { preserveSourceNotes, restoreSourceNotes } from "./source-notes";

type RemovedSource = ReturnType<typeof preserveSourceNotes> & {
  source: Source;
  annotations: Annotation[];
};

let connection: ReturnType<typeof openDB> | undefined;
function getDatabase() {
  connection ??= openDB("nemodoc", 2, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore("notebooks", { keyPath: "id" });
        database.createObjectStore("sources", { keyPath: "id" });
        database.createObjectStore("annotations", { keyPath: "id" });
      }
      if (oldVersion < 2)
        database.createObjectStore("artifacts", { keyPath: "id" });
    },
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}
export const storage = {
  async read() {
    const database = await getDatabase();
    const [notebooks, sources, annotations, artifacts] = await Promise.all([
      database.getAll("notebooks") as Promise<Notebook[]>,
      database.getAll("sources") as Promise<Source[]>,
      database.getAll("annotations") as Promise<Annotation[]>,
      database.getAll("artifacts") as Promise<StudyArtifact[]>,
    ]);
    return { notebooks, sources, annotations, artifacts };
  },
  async notebook(value: Notebook) {
    await (await getDatabase()).put("notebooks", value);
  },
  async source(value: Source) {
    await (await getDatabase()).put("sources", value);
  },
  async updateSource(
    id: string,
    patch: Partial<
      Pick<
        Source,
        | "readingState"
        | "bookmarks"
        | "pageAspects"
        | "pages"
        | "ocr"
        | "suggestedQuestions"
        | "sectionQuestions"
        | "sectionSummaries"
      >
    >,
  ) {
    const tx = (await getDatabase()).transaction("sources", "readwrite");
    const current = (await tx.store.get(id)) as Source | undefined;
    if (current) await tx.store.put({ ...current, ...patch });
    await tx.done;
  },
  async saveSectionQuestions(
    id: string,
    start: number,
    pages: string[],
    questions: string[],
  ) {
    const tx = (await getDatabase()).transaction("sources", "readwrite");
    const source = (await tx.store.get(id)) as Source | undefined;
    // Merge into the latest record, even when another tab has saved a different section.
    if (
      !source ||
      pages.some((page, i) => page !== source.pages[start - 1 + i])
    )
      throw new Error("The document changed before the questions were saved.");
    const key = `${start}-${start + pages.length - 1}`;
    await tx.store.put({
      ...source,
      sectionQuestions: { ...source.sectionQuestions, [key]: questions },
    });
    await tx.done;
  },
  async saveSectionSummaries(
    id: string,
    pages: string[],
    summaries: Record<string, string>,
  ) {
    const tx = (await getDatabase()).transaction("sources", "readwrite");
    const source = (await tx.store.get(id)) as Source | undefined;
    if (
      !source ||
      pages.length !== source.pages.length ||
      pages.some((text, index) => source.pages[index] !== text)
    )
      throw new Error("The document changed before the summaries were saved.");
    await tx.store.put({
      ...source,
      sectionSummaries: { ...source.sectionSummaries, ...summaries },
    });
    await tx.done;
  },
  async artifact(value: StudyArtifact) {
    await (await getDatabase()).put("artifacts", value);
  },
  async removeArtifact(id: string) {
    await (await getDatabase()).delete("artifacts", id);
  },
  async restore(values: {
    notebooks: Notebook[];
    sources: Source[];
    annotations: Annotation[];
    artifacts: StudyArtifact[];
  }) {
    const database = await getDatabase();
    const tx = database.transaction(
      ["notebooks", "sources", "annotations", "artifacts"],
      "readwrite",
    );
    try {
      for (const name of [
        "notebooks",
        "sources",
        "annotations",
        "artifacts",
      ] as const) {
        for (const value of values[name]) await tx.objectStore(name).put(value);
      }
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* A failed request may have already aborted it. */
      }
      await tx.done.catch(() => {});
      throw error;
    }
  },
  async annotation(value: Annotation) {
    const tx = (await getDatabase()).transaction(
      ["annotations", "sources"],
      "readwrite",
    );
    if (await tx.objectStore("sources").getKey(value.sourceId))
      await tx.objectStore("annotations").put(value);
    await tx.done;
  },
  async removeAnnotation(id: string) {
    await (await getDatabase()).delete("annotations", id);
  },
  async replaceAnnotations(previous: Annotation[], next: Annotation[]) {
    const tx = (await getDatabase()).transaction(
      ["annotations", "sources"],
      "readwrite",
    );
    try {
      const sources = new Set(await tx.objectStore("sources").getAllKeys());
      for (const a of previous)
        if (!next.some((n) => n.id === a.id))
          await tx.objectStore("annotations").delete(a.id);
      for (const a of next)
        if (
          sources.has(a.sourceId) &&
          previous.find((n) => n.id === a.id) !== a
        )
          await tx.objectStore("annotations").put(a);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* A failed request may have already aborted it. */
      }
      await tx.done.catch(() => {});
      throw error;
    }
  },
  async removeSource(id: string): Promise<RemovedSource | undefined> {
    const database = await getDatabase();
    const tx = database.transaction(
      ["sources", "annotations", "notebooks"],
      "readwrite",
    );
    try {
      const source = (await tx.objectStore("sources").get(id)) as
        Source | undefined;
      const notebook =
        source &&
        ((await tx.objectStore("notebooks").get(source.notebookId)) as
          Notebook | undefined);
      if (!source || !notebook) {
        await tx.done;
        return;
      }
      const annotations = (
        (await tx.objectStore("annotations").getAll()) as Annotation[]
      ).filter((annotation) => annotation.sourceId === id);
      const preserved = preserveSourceNotes(notebook, source, annotations);
      await tx.objectStore("notebooks").put(preserved.notebook);
      await tx.objectStore("sources").delete(id);
      for (const annotation of annotations)
        await tx.objectStore("annotations").delete(annotation.id);
      await tx.done;
      return { ...preserved, source, annotations };
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* A failed request may have already aborted it. */
      }
      await tx.done.catch(() => {});
      throw error;
    }
  },
  async restoreSource(removed: RemovedSource) {
    const tx = (await getDatabase()).transaction(
      ["sources", "annotations", "notebooks"],
      "readwrite",
    );
    try {
      const notebook = (await tx
        .objectStore("notebooks")
        .get(removed.source.notebookId)) as Notebook | undefined;
      if (!notebook)
        throw new Error("The notebook for this source no longer exists.");
      const updated = restoreSourceNotes(
        notebook,
        removed.passages,
        removed.block,
      );
      await tx.objectStore("sources").put(removed.source);
      for (const annotation of removed.annotations)
        await tx.objectStore("annotations").put(annotation);
      await tx.objectStore("notebooks").put(updated);
      await tx.done;
      return updated;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* A failed request may have already aborted it. */
      }
      await tx.done.catch(() => {});
      throw error;
    }
  },
};
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
