import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { Source } from "../types";
import { apiSourceJSON } from "./api";
import { pdfQuestionsSchema } from "./pdf-questions";
import { storage } from "./storage";

// Only enqueue new imports, OCR changes and explicit requests. Opening a
// notebook or its search box must never send an existing PDF to a provider.
export function usePdfSuggestions(
  sources: Source[],
  configured: boolean,
  setSources: Dispatch<SetStateAction<Source[]>>,
) {
  const [queue, setQueue] = useState<string[]>([]);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const enqueue = (id: string) => {
    if (!configured) return;
    setQueue((ids) => (ids.includes(id) ? ids : [...ids, id]));
  };
  // Process batch uploads sequentially. Reading progress and bookmark saves
  // replace the source object but leave the page text array unchanged.
  const id = queue[0];
  const source = sources.find((item) => item.id === id);
  const name = source?.name;
  const pages = source?.pages;
  const cached = source?.suggestedQuestions;
  useEffect(() => {
    if (!id) return;
    const finish = () => setQueue((ids) => ids.filter((item) => item !== id));
    if (!configured || !name || cached || !pages?.some((text) => text.trim())) {
      finish();
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void apiSourceJSON<{ questions: string[] }>(
      "/api/suggestions",
      { sources: [{ id, name, pages }] },
      signal,
    )
      .then(async ({ questions }) => {
        if (signal.aborted) return;
        const patch = {
          suggestedQuestions: pdfQuestionsSchema.parse(questions),
        };
        await storage.updateSource(id, patch);
        if (signal.aborted) return;
        setSources((list) =>
          list.map((item) =>
            item.id === id && item.pages === pages
              ? { ...item, ...patch }
              : item,
          ),
        );
      })
      .catch(() => {
        if (!signal.aborted) setFailed((ids) => new Set(ids).add(id));
      })
      .finally(() => {
        if (!signal.aborted) finish();
      });
    return () => controller.abort();
  }, [id, name, pages, cached, configured, setSources]);
  return { enqueue, queue, failed };
}
