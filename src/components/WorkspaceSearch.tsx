import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  CornerDownLeft,
  FileText,
  History,
  Layers,
  NotebookPen,
  Search,
  type LucideIcon,
} from "lucide-react";
import type { SearchNote } from "../lib/search-notes";
import type { Source } from "../types";
import "./workspace-search.css";

interface SearchProps {
  sources: Source[];
  notes: SearchNote[];
  questions: string[];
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

function studyPrompts(sources: Source[]) {
  const [first] = sources;
  const name = first.name.replace(/\.(pdf|pptx)$/i, "");
  const headings = first.pages
    .slice(1, 8)
    .map((page) => page.slice(0, 80).split("\n", 1)[0].trim())
    .filter(
      (title) => title.length > 8 && title.length < 65 && !/[.!?]$/.test(title),
    );
  return [
    sources.length > 1
      ? "Where do my sources agree or disagree?"
      : `What are the main ideas in “${name}”?`,
    ...[...new Set(headings)]
      .slice(0, 2)
      .map((title, index) =>
        index
          ? `Can you give me an example from “${title}”?`
          : `What does “${title}” mean in context?`,
      ),
    "Which concepts should I understand first?",
    "Explain the key terms with examples.",
    "Quiz me on the most important points.",
    "What evidence supports the main argument?",
  ];
}

function suggestions(
  query: string,
  { sources, notes, questions, onSource, onNote, onAsk, onSearch }: SearchProps,
) {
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
  const recent = new Set(questions.slice(-10).reverse());
  const prompts = [
    ...[...recent].filter(matches).slice(0, 2),
    ...studyPrompts(sources),
  ];
  for (const label of new Set(prompts)) {
    if (matches(label))
      results.push({
        icon: recent.has(label) ? History : Layers,
        label,
        select: () => onAsk(label),
      });
    if (results.length === 6) break;
  }
  return results;
}

export function WorkspaceSearch(props: SearchProps) {
  const { onAsk, onSearch, disabled } = props;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const text = query.trim();
  const items = open ? suggestions(text, props) : [];
  const selected = items[active];
  const show = () => {
    setActive(-1);
    setOpen(true);
  };
  const choose = (action: () => void) => {
    setOpen(false);
    setQuery("");
    input.current?.blur();
    action();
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
    <div className="workspace-search" role="search">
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
          aria-expanded={items.length > 0}
          aria-controls={items.length ? "notebook-suggestions" : undefined}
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
          onBlur={() => setOpen(false)}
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
              const count = open
                ? items.length
                : suggestions(text, props).length;
              if (!count) return;
              setOpen(true);
              const down = event.key === "ArrowDown";
              const index = selected ? active : down ? -1 : 0;
              setActive((index + (down ? 1 : -1) + count) % count);
            }
          }}
        />
        {!query && (
          <kbd aria-hidden="true" onClick={() => input.current?.focus()}>
            {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"} K
          </kbd>
        )}
      </div>
      <button
        type="button"
        className="workspace-ask"
        disabled={disabled}
        onClick={() => choose(() => onAsk(text))}
      >
        <Layers size={17} /> Ask
      </button>
      {items.length > 0 && (
        <div
          className="workspace-suggestions"
          role="listbox"
          aria-label="Notebook suggestions"
          id="notebook-suggestions"
          onMouseDown={(event) => event.preventDefault()}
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
      )}
    </div>
  );
}
