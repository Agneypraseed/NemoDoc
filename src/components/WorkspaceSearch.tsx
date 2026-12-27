import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  CornerDownLeft,
  FileText,
  History,
  Layers,
  ListTree,
  NotebookPen,
  Search,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import type { PdfSection } from "../lib/pdf-sections";
import type { SearchNote } from "../lib/search-notes";
import type { Source } from "../types";
import "./workspace-search.css";

interface SearchSection extends PdfSection {
  selected: boolean;
  onSelect: (selected: boolean) => void;
  unavailable?: string;
}

interface SearchProps {
  sources: Source[];
  notes: SearchNote[];
  questions: string[];
  pdfQuestions?: string[];
  section?: SearchSection;
  onSuggestionsOpen?: (open: boolean) => void;
  preparing: boolean;
  failed: boolean;
  onGenerate?: () => void;
  onAsk: (question: string) => void;
  onSearch: (query: string) => void;
  onNote: (note: SearchNote) => void;
  onSource: (id: string) => void;
  disabled: boolean;
}

interface Suggestion {
  icon: LucideIcon;
  label: string;
  select: () => void;
}

function generateLabel(section: boolean, failed: boolean) {
  if (section)
    return failed
      ? "Retry generating section questions"
      : "Generate questions from this section";
  return failed
    ? "Retry generating PDF questions"
    : "Generate questions from this PDF";
}

function questionOptions(query: string, props: SearchProps): Suggestion[] {
  const { questions, pdfQuestions, preparing, failed, onGenerate, onAsk } =
    props;
  const scoped = !!props.section?.selected;
  const recent = new Set(
    scoped && !query ? [] : questions.slice(-10).reverse(),
  );
  const matches = (label: string) =>
    label.toLowerCase().includes(query.toLowerCase());
  const prompts =
    pdfQuestions ??
    (scoped || preparing || onGenerate
      ? []
      : [
          "What are the main ideas in my sources?",
          "Which concepts should I understand first?",
          "Explain the key terms with examples.",
          "Quiz me on the most important points.",
          "What evidence supports the main argument?",
        ]);
  const history = [...recent].filter(matches).slice(0, 2);
  const labels =
    !query && (pdfQuestions || preparing) ? prompts : [...history, ...prompts];
  const options: Suggestion[] = [];
  if (!query && onGenerate) {
    options.push({
      icon: Sparkles,
      label: generateLabel(scoped, failed),
      select: onGenerate,
    });
  }
  for (const label of new Set(labels)) {
    if (matches(label))
      options.push({
        icon: pdfQuestions?.includes(label)
          ? Sparkles
          : recent.has(label)
            ? History
            : Layers,
        label,
        select: () => onAsk(label),
      });
  }
  return options;
}

function suggestions(query: string, props: SearchProps) {
  const { sources, notes, onSource, onNote, onSearch } = props;
  const results: Suggestion[] = [];
  const term = query.toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(term);
  if (query) {
    results.push({
      icon: Search,
      label: `Search for “${query}”`,
      select: () => onSearch(query),
    });
    for (const source of sources) {
      if (matches(source.name))
        results.push({
          icon: FileText,
          label: source.name,
          select: () => onSource(source.id),
        });
      if (results.length === 3) break;
    }
    for (const note of notes) {
      if (matches(note.title) || matches(note.text))
        results.push({
          icon: NotebookPen,
          label: note.title,
          select: () => onNote(note),
        });
      if (results.length === 5) break;
    }
  }
  if (!sources.length) return results;
  return [...results, ...questionOptions(query, props)].slice(0, 6);
}

const scopes = [
  { section: true, label: "This section", id: "section-tab", icon: ListTree },
  {
    section: false,
    label: "Entire document",
    id: "document-tab",
    icon: BookOpen,
  },
];

function ScopeTabs({
  section,
  returnToSearch,
}: {
  section: SearchSection;
  returnToSearch: (key?: string) => void;
}) {
  return (
    <div
      className="workspace-scopes"
      role="tablist"
      aria-label="Question scope"
      onKeyDown={(event) => {
        const { key } = event;
        if (["Escape", "ArrowDown", "ArrowUp"].includes(key)) {
          returnToSearch(key);
        } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) {
          const select = key === "Home" || (key !== "End" && !section.selected);
          section.onSelect(select);
          document
            .getElementById(select ? "section-tab" : "document-tab")
            ?.focus();
        } else return;
        // The reader also listens for arrow keys to navigate pages.
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {scopes.map(({ section: scoped, id, label, icon: Icon }) => (
        <button
          key={id}
          id={id}
          type="button"
          role="tab"
          aria-selected={section.selected === scoped}
          aria-controls="question-panel"
          tabIndex={section.selected === scoped ? 0 : -1}
          onClick={() => {
            returnToSearch();
            section.onSelect(scoped);
          }}
        >
          <Icon size={15} aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

function SectionHeading({ section }: { section: PdfSection }) {
  const { start, end, title } = section;
  const range = start === end ? `Page ${start}` : `Pages ${start}–${end}`;
  return (
    <div className="workspace-section-heading" title={title}>
      {title !== range && <strong>{title}</strong>}
      <span>{range}</span>
    </div>
  );
}

function useSuggestions(props: SearchProps, open: boolean, text: string) {
  const items = open ? suggestions(text, props) : [];
  const browsing = open && !text;
  const section = browsing ? props.section : undefined;
  let status: string | undefined;
  if (browsing && !items.length) {
    if (section?.selected)
      status = section.unavailable ?? "Generating questions from this section…";
    else if (props.preparing) status = "Generating questions from this PDF…";
  }
  const notifyBrowsing = useEffectEvent((value: boolean) =>
    props.onSuggestionsOpen?.(value),
  );
  useEffect(() => {
    if (!browsing) return;
    notifyBrowsing(true);
    return () => notifyBrowsing(false);
  }, [browsing]);
  return {
    items,
    section,
    status,
    expanded: !!(items.length || section || status),
  };
}

export function WorkspaceSearch(props: SearchProps) {
  const { onAsk, onSearch, disabled } = props;
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const text = query.trim();
  const { items, section, status, expanded } = useSuggestions(
    props,
    open,
    text,
  );
  const selected = items[active];
  useEffect(() => {
    setActive(-1);
  }, [props.section?.start, props.section?.selected]);
  const show = () => {
    setActive(-1);
    setOpen(true);
  };
  const choose = (action: () => void) => {
    if (action === props.onGenerate) {
      setActive(-1);
      action();
      return;
    }
    setOpen(false);
    setQuery("");
    input.current?.blur();
    action();
  };
  const move = (down: boolean) => {
    const count = open ? items.length : suggestions(text, props).length;
    if (!count) return;
    setOpen(true);
    const index = selected ? active : down ? -1 : 0;
    setActive((index + (down ? 1 : -1) + count) % count);
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        disabled ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "k" ||
        document.querySelector("dialog[open]") ||
        input.current?.closest("[inert]") ||
        document.fullscreenElement
      )
        return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
      show();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [disabled]);
  useEffect(() => {
    document.getElementById(`notebook-option-${active}`)?.scrollIntoView({
      block: "nearest",
    });
  }, [active]);
  return (
    <div
      className="workspace-search"
      role="search"
      onBlur={(event) => {
        if (
          event.relatedTarget !== input.current &&
          !popup.current?.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <div className="workspace-search-field">
        <button
          type="button"
          aria-label="Search ideas"
          title="Search sources and notes"
          disabled={disabled}
          onClick={() => choose(() => onSearch(text))}
        >
          <Search size={17} />
        </button>
        <input
          ref={input}
          role="combobox"
          aria-label="Search notebook"
          aria-keyshortcuts="Control+k Meta+k"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? "notebook-suggestions" : undefined}
          aria-activedescendant={
            selected ? `notebook-option-${active}` : undefined
          }
          autoComplete="off"
          placeholder="Search…"
          value={query}
          disabled={disabled}
          maxLength={8000}
          onClick={show}
          onFocus={show}
          onChange={(event) => {
            setQuery(event.target.value);
            show();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(selected?.select ?? (() => onSearch(text)));
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              move(event.key === "ArrowDown");
            }
          }}
        />
        {!query && (
          <kbd aria-hidden="true" onClick={() => input.current?.focus()}>
            {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"} K
          </kbd>
        )}
      </div>
      {expanded && (
        <div
          className="workspace-suggestions"
          ref={popup}
          onMouseDown={(event) => event.preventDefault()}
        >
          {section && (
            <ScopeTabs
              section={section}
              returnToSearch={(key) => {
                input.current?.focus();
                if (key === "Escape") setOpen(false);
                else if (key) move(key === "ArrowDown");
              }}
            />
          )}
          <div
            className="workspace-suggestion-panel"
            key={section?.selected ? section.start : "document"}
            id="question-panel"
            role={section ? "tabpanel" : undefined}
            aria-labelledby={
              section && (section.selected ? "section-tab" : "document-tab")
            }
          >
            {section?.selected && <SectionHeading section={section} />}
            {status && <div role="status">{status}</div>}
            <div
              role="listbox"
              aria-label="Notebook suggestions"
              id="notebook-suggestions"
            >
              {items.map(({ icon: Icon, label, select }, index) => (
                <button
                  type="button"
                  id={`notebook-option-${index}`}
                  key={index}
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === active}
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(select)}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                  {index === active ? (
                    <CornerDownLeft size={16} />
                  ) : (
                    <ChevronRight size={16} />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <button
        type="button"
        className="workspace-ask"
        disabled={disabled}
        onClick={() => choose(() => onAsk(text))}
      >
        <Layers size={17} /> Ask
      </button>
    </div>
  );
}
