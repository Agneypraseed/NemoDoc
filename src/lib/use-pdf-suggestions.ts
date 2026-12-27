import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Source } from "../types";
import { sectionKey, type PdfSection } from "./pdf-sections";
import { apiSourceJSON } from "./api";
import { pdfQuestionsSchema } from "./pdf-questions";
import { storage } from "./storage";

type Request = { id: string; key: string; section?: PdfSection };

export const requestKey = (id: string, section?: PdfSection) =>
  JSON.stringify([id, section && sectionKey(section)]);

export function usePdfSuggestions(
  sources: Source[],
  configured: boolean,
  setSources: Dispatch<SetStateAction<Source[]>>,
) {
  const [queue, setQueue] = useState<Request[]>([]);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const enqueue = useCallback(
    (id: string, section?: PdfSection) => {
      if (!configured) return;
      const key = requestKey(id, section);
      setQueue((jobs) =>
        jobs.some((job) => job.key === key)
          ? jobs
          : [...jobs, { id, key, section }],
      );
    },
    [configured],
  );
  // Process batch uploads sequentially. Reading progress and bookmark saves
  // replace the source object but leave the page text array unchanged.
  const job = queue[0];
  const source = sources.find((item) => item.id === job?.id);
  const name = source?.name;
  const pages = source?.pages;
  const cached = job?.section
    ? source?.sectionQuestions?.[sectionKey(job.section)]
    : source?.suggestedQuestions;
  useEffect(() => {
    if (!job) return;
    const { id, section } = job;
    const finish = () =>
      setQueue((jobs) => jobs.filter((item) => item !== job));
    const excerpts = section
      ? pages?.slice(section.start - 1, section.end)
      : pages;
    if (
      !configured ||
      !name ||
      cached ||
      !excerpts?.some((text) => text.trim())
    ) {
      finish();
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void apiSourceJSON<{ questions: string[] }>(
      "/api/suggestions",
      { sources: [{ id, name, pages: excerpts }], startPage: section?.start },
      signal,
    )
      .then(async ({ questions }) => {
        if (signal.aborted) return;
        const valid = pdfQuestionsSchema.parse(questions);
        if (section) {
          await storage.saveSectionQuestions(
            id,
            section.start,
            excerpts,
            valid,
          );
        } else {
          await storage.updateSource(id, { suggestedQuestions: valid });
        }
        if (signal.aborted) return;
        setSources((list) =>
          list.map((item) => {
            if (item.id !== id || item.pages !== pages) return item;
            return section
              ? {
                  ...item,
                  sectionQuestions: {
                    ...item.sectionQuestions,
                    [sectionKey(section)]: valid,
                  },
                }
              : { ...item, suggestedQuestions: valid };
          }),
        );
      })
      .catch(() => {
        if (!signal.aborted) setFailed((ids) => new Set(ids).add(job.key));
      })
      .finally(() => {
        if (!signal.aborted) finish();
      });
    return () => controller.abort();
  }, [job, name, pages, cached, configured, setSources]);
  return { enqueue, queue, failed };
}
