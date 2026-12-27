import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import type { Source } from "../types";
import { apiSourceJSON } from "./api";
import {
  sectionKey,
  type PdfContentsNode,
  type PdfSection,
} from "./pdf-sections";
import { storage } from "./storage";

const response = z.object({
  summaries: z.array(
    z.object({
      start: z.number().int(),
      end: z.number().int(),
      summary: z.string().trim().min(1).max(320),
    }),
  ),
});

function readableRanges(nodes: PdfContentsNode[], pages: string[]) {
  const ranges = new Map<string, PdfSection>();
  const visit = ({ start, end, title, children }: PdfContentsNode) => {
    const key = sectionKey({ start, end });
    if (
      !ranges.has(key) &&
      pages.slice(start - 1, end).some((text) => text.trim())
    )
      ranges.set(key, { start, end, title: title.slice(0, 500) });
    children.forEach(visit);
  };
  nodes.forEach(visit);
  return [...ranges.values()];
}

async function loadBatch(
  id: string,
  name: string,
  pages: string[],
  sections: PdfSection[],
  signal: AbortSignal,
) {
  const payload = pages.map((text, index) =>
    sections.some(({ start, end }) => start <= index + 1 && index + 1 <= end)
      ? text
      : "",
  );
  const result = await apiSourceJSON<unknown>(
    "/api/section-summaries",
    {
      sources: [{ id, name, pages: payload }],
      sections,
    },
    signal,
  );
  const summaries = Object.fromEntries(
    response
      .parse(result)
      .summaries.map((item) => [sectionKey(item), item.summary]),
  );
  if (
    Object.keys(summaries).length !== sections.length ||
    !sections.every((section) => summaries[sectionKey(section)])
  )
    throw new Error("Missing section summaries. Try again.");
  return summaries;
}

export interface SummaryOptions {
  configured: boolean;
  auto: boolean;
  onSaved: (
    id: string,
    pages: string[],
    summaries: Record<string, string>,
  ) => void;
}

export function useSectionSummaries(
  { id, name, pages, sectionSummaries }: Source,
  nodes: PdfContentsNode[],
  ready: boolean,
  { auto, configured, onSaved }: SummaryOptions,
) {
  const [visible, setVisible] = useState<boolean>();
  const [requested, setRequested] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = visible ?? (auto || !!sectionSummaries);
  const ranges = useMemo(() => readableRanges(nodes, pages), [nodes, pages]);
  const batch = useMemo(
    () =>
      ranges
        .filter((range) => !sectionSummaries?.[sectionKey(range)])
        .slice(0, 4),
    [ranges, sectionSummaries],
  );
  const loading =
    ready && configured && (auto || requested) && !failed && !!batch.length;
  useEffect(() => {
    setFailed(false);
  }, [pages]);
  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadBatch(id, name, pages, batch, signal)
      .then(async (summaries) => {
        signal.throwIfAborted();
        await storage.saveSectionSummaries(id, pages, summaries);
        onSaved(id, pages, summaries);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [batch, id, name, pages, onSaved, loading]);
  const toggle = () => {
    setVisible(!shown);
    if (!shown) setRequested(true);
  };
  return {
    shown,
    toggle,
    loading,
    failed,
    canShow: !!ranges.length && (configured || !!sectionSummaries),
    retry: () => {
      setRequested(true);
      setFailed(false);
    },
    resume: !!batch.length && configured && shown && !auto && !requested,
  };
}
