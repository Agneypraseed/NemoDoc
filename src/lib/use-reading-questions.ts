import { useCallback, useEffect, useMemo, useState } from "react";
import type { Source } from "../types";
import { pdfSections, sectionKey, type PdfSection } from "./pdf-sections";
import { requestKey, type usePdfSuggestions } from "./use-pdf-suggestions";

type Outline = Parameters<typeof pdfSections>[1];
type Suggestions = ReturnType<typeof usePdfSuggestions>;

function useQuestionScope(
  pdf: Source | undefined,
  page: number,
  configured: boolean,
) {
  const [outline, setOutline] = useState<{ id: string; entries: Outline }>();
  const onOutline = useCallback(
    (id: string, entries: Outline) => setOutline({ id, entries }),
    [],
  );
  const [scope, setScope] = useState<{ id: string; selected: boolean }>();
  const id = pdf?.id;
  const pages = pdf?.pages;
  const ranges = useMemo(
    () =>
      pages && outline && outline.id === id
        ? pdfSections(pages, outline.entries)
        : [],
    [pages, id, outline],
  );
  const current = pdf?.readingState?.page ?? page;
  const range = ranges.find(
    ({ start, end }) => start <= current && current <= end,
  );
  const selected =
    scope && scope.id === id
      ? scope.selected
      : configured || !!pdf?.sectionQuestions;
  const tabs =
    range && id
      ? {
          ...range,
          selected,
          onSelect: (selected: boolean) => setScope({ id, selected }),
        }
      : undefined;
  return { onOutline, tabs, section: selected ? range : undefined };
}

function useQuestionSet(
  pdf: Source | undefined,
  section: PdfSection | undefined,
  configured: boolean,
) {
  const pages = pdf?.pages;
  const questions = section
    ? pdf?.sectionQuestions?.[sectionKey(section)]
    : pdf?.suggestedQuestions;
  const readable = useMemo(
    () =>
      (section ? pages?.slice(section.start - 1, section.end) : pages)?.some(
        (text) => text.trim(),
      ),
    [pages, section],
  );
  const unavailable =
    questions || !section
      ? undefined
      : !readable
        ? "Run text recognition on this section to get questions."
        : !configured
          ? "Connect an AI model to generate section questions."
          : undefined;
  return {
    questions,
    unavailable,
    canGenerate: !questions && configured && readable,
  };
}

function hasStarted(pdf: Source, queue: Suggestions["queue"]) {
  return !!(
    pdf.suggestedQuestions ||
    pdf.sectionQuestions ||
    queue.some((job) => job.id === pdf.id)
  );
}

export function useReadingQuestions(
  pdf: Source | undefined,
  page: number,
  configured: boolean,
  chatOpen: boolean,
  { enqueue, queue, failed }: Suggestions,
) {
  const [searchOpen, setSearchOpen] = useState(false);
  const { onOutline, tabs, section } = useQuestionScope(pdf, page, configured);
  const { questions, unavailable, canGenerate } = useQuestionSet(
    pdf,
    section,
    configured,
  );
  const id = pdf?.id;
  const key = id && requestKey(id, section);
  const queued = queue.some((job) => job.key === key);
  const failure = !!key && failed.has(key);
  // Only generate while the user is looking at suggestions. Old imports without
  // any questions still need an explicit request before sending text to AI.
  const auto =
    canGenerate &&
    section &&
    !failure &&
    (searchOpen || chatOpen) &&
    pdf &&
    hasStarted(pdf, queue);
  useEffect(() => {
    if (!auto || !section || !id || queue.length) return;
    // Let the reader settle before sending just the pages in this section.
    const timer = setTimeout(() => enqueue(id, section), 450);
    return () => clearTimeout(timer);
  }, [auto, section, id, queue.length, enqueue]);
  const preparing = !!(queued || auto);
  return {
    onOutline,
    search: {
      section: tabs && { ...tabs, unavailable },
      onSuggestionsOpen: setSearchOpen,
      pdfQuestions: questions,
      preparing,
      failed: failure,
      onGenerate:
        id && canGenerate && !preparing
          ? () => enqueue(id, section)
          : undefined,
    },
    chatQuestions: questions ?? pdf?.suggestedQuestions,
    preparing,
    section,
  };
}
