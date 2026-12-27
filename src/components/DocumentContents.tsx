import { useId, useMemo, useState } from "react";
import { ChevronRight, Sparkles } from "lucide-react";
import {
  pdfContents,
  sectionKey,
  type PdfContentsNode,
} from "../lib/pdf-sections";
import {
  useSectionSummaries,
  type SummaryOptions,
} from "../lib/use-section-summaries";
import type { Source } from "../types";
import type { DocumentOutline } from "./ReaderNavigation";

type SummaryIndex = Source["sectionSummaries"];

function pageTitle(source: Source, page: number) {
  const label = source.kind === "pptx" ? "Slide" : "Page";
  return (
    source.pages[page - 1]
      .trim()
      .split(/\n|\.\s/, 1)[0]
      .trim() || `${label} ${page}`
  );
}

function activeSection(
  nodes: PdfContentsNode[],
  page: number,
): PdfContentsNode | undefined {
  const node = nodes
    .filter(({ start, end }) => start <= page && page <= end)
    .at(-1);
  return node && (activeSection(node.children, page) ?? node);
}

function SectionRow({
  node,
  source,
  page,
  active,
  summaries,
  navigate,
}: {
  node: PdfContentsNode;
  source: Source;
  page: number;
  active: PdfContentsNode | undefined;
  summaries: SummaryIndex;
  navigate: (page: number) => void;
}) {
  const id = useId();
  const inside = page >= node.start && page <= node.end;
  const [expansion, setExpansion] = useState<{
    inside: boolean;
    expanded: boolean;
  }>();
  const open = expansion?.inside === inside ? expansion.expanded : inside;
  const isPageRange = node.title === `Pages ${node.start}–${node.end}`;
  const collapsible = node.children.length > 0 || isPageRange;
  const summary = summaries?.[sectionKey(node)];
  const title =
    node.title === `Page ${node.start}`
      ? pageTitle(source, node.start)
      : node.title;
  return (
    <li className="contents-section">
      <div className="contents-section-row">
        {collapsible ? (
          <button
            type="button"
            className="contents-toggle"
            aria-label={`${open ? "Collapse" : "Expand"} ${title}`}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setExpansion({ inside, expanded: !open })}
          >
            <ChevronRight size={14} aria-hidden />
          </button>
        ) : (
          <span className="contents-toggle-spacer" />
        )}
        <button
          type="button"
          className="contents-link"
          title={title}
          aria-current={
            active === node && (!isPageRange || !open || page === node.start)
              ? "page"
              : undefined
          }
          onClick={() => navigate(node.start)}
        >
          <small>{node.start}</small>
          <span>{title}</span>
        </button>
      </div>
      {summary && <p className="contents-summary">{summary}</p>}
      {collapsible && (
        <ul className="contents-children" id={id} hidden={!open}>
          {node.children.map((child, index) => (
            <SectionRow
              key={index}
              {...{ source, page, active, summaries, navigate }}
              node={child}
            />
          ))}
          {isPageRange &&
            Array.from({ length: node.end - node.start }, (_, index) => {
              const number = node.start + index + 1;
              return (
                <li key={number}>
                  <button
                    type="button"
                    className="contents-link"
                    aria-current={number === page ? "page" : undefined}
                    onClick={() => navigate(number)}
                  >
                    <small>{number}</small>
                    <span>{pageTitle(source, number)}</span>
                  </button>
                </li>
              );
            })}
        </ul>
      )}
    </li>
  );
}

function PdfContents({
  source,
  outline,
  page,
  navigate,
  ready,
  options,
}: {
  source: Source;
  outline: DocumentOutline;
  page: number;
  navigate: (page: number) => void;
  ready: boolean;
  options: SummaryOptions;
}) {
  const nodes = useMemo(
    () => pdfContents(source.pages, outline),
    [source.pages, outline],
  );
  const summary = useSectionSummaries(source, nodes, ready, options);
  const active = activeSection(nodes, page);
  return (
    <nav className="document-contents" aria-label="Contents">
      <div className="sidebar-section-heading">
        Contents
        {summary.canShow && (
          <button
            type="button"
            className="contents-summary-toggle"
            onClick={summary.toggle}
            aria-pressed={summary.shown}
            aria-label="Summaries"
          >
            <Sparkles size={12} aria-hidden /> Summaries
          </button>
        )}
      </div>
      {summary.shown && (
        <div className="contents-summary-status">
          {summary.loading && <span role="status">Generating summaries…</span>}
          {summary.failed && (
            <button type="button" onClick={summary.retry}>
              Retry summaries
            </button>
          )}
          {summary.resume && (
            <button type="button" onClick={summary.retry}>
              Generate missing summaries
            </button>
          )}
        </div>
      )}
      <ul className="contents-scroll contents-tree" aria-label="PDF sections">
        {nodes.map((node, index) => (
          <SectionRow
            key={index}
            {...{ node, source, page, active, navigate }}
            summaries={summary.shown ? source.sectionSummaries : undefined}
          />
        ))}
      </ul>
    </nav>
  );
}

export function DocumentContents(props: {
  source: Source;
  outline: DocumentOutline;
  page: number;
  navigate: (page: number) => void;
  ready: boolean;
  summaryOptions: SummaryOptions;
}) {
  const { source, page, navigate, summaryOptions } = props;
  if (source.kind === "pdf")
    return <PdfContents {...props} options={summaryOptions} />;
  return (
    <nav className="document-contents" aria-label="Contents">
      <div className="sidebar-section-heading">Contents</div>
      <div className="contents-scroll">
        {source.pages.map((_, index) => (
          <button
            key={index}
            className="contents-link"
            aria-current={index + 1 === page ? "page" : undefined}
            onClick={() => navigate(index + 1)}
          >
            <small>{index + 1}</small>
            <span>{pageTitle(source, index + 1)}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
