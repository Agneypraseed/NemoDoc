import { useMemo } from "react";
import type { Source } from "../types";
import type { useDocumentOutline } from "./ReaderNavigation";

export function DocumentContents({
  source,
  outline,
  page,
  navigate,
}: {
  source: Source;
  outline: ReturnType<typeof useDocumentOutline>;
  page: number;
  navigate: (page: number) => void;
}) {
  const entries = useMemo(() => {
    if (outline.length) return outline;
    const label = source.kind === "pptx" ? "Slide" : "Page";
    return source.pages.map((text, index) => {
      const heading = text
        .trim()
        .split(/\n|\.\s/, 1)[0]
        .trim();
      return {
        title: heading || `${label} ${index + 1}`,
        page: index + 1,
        depth: 0,
      };
    });
  }, [source.pages, source.kind, outline]);
  const active = entries.reduce(
    (current, item, index) => (item.page <= page ? index : current),
    -1,
  );
  return (
    <nav className="document-contents" aria-label="Contents">
      <div className="sidebar-section-heading">Contents</div>
      <div className="contents-scroll">
        {entries.map((item, index) => (
          <button
            key={index}
            className="contents-link"
            style={{ paddingLeft: 10 + Math.min(item.depth, 5) * 10 }}
            aria-current={index === active ? "page" : undefined}
            title={item.title}
            onClick={() => navigate(item.page)}
          >
            <small>{item.page}</small>
            <span>{item.title}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
