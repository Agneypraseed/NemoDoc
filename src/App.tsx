import { availableCitations } from "./lib/source-citations";
import { AnswerEditor } from "./components/AnswerEditor";
import { Brand } from "./components/Brand";
import { NotebookLoading } from "./components/NotebookLoading";
import { ConversationComposer } from "./components/ConversationComposer";
import { SupportingPages } from "./components/SupportingPages";
import {
  explicitPage,
  pageOnlyRequest,
  wantsPages,
} from "./lib/supporting-pages";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  FolderOpen,
  Grid2X2,
  Layers,
  LoaderCircle,
  MessageSquare,
  NotebookPen,
  Plus,
  Search,
  Settings2,
  Trash2,
  RefreshCw,
  Upload,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { Reader } from "./components/Reader";
import { Modal } from "./components/Modal";
import { importDocument } from "./lib/documents";
import { download, storage } from "./lib/storage";
import { streamChat } from "./lib/chat";
import { citationMarkdown, citedExcerpts } from "./lib/citations";
import { exportNotebookNotes } from "./lib/notes-export";
import {
  editNotebookAnswer,
  isCompletedAssistantAnswer,
  saveAnswerToNotes,
  updateStreamedAnswer,
} from "./lib/save-answer";
import { saveResearchToNotes } from "./lib/research-report";
import type { WorkflowRun } from "./workspace-types";
import { usePdfSuggestions } from "./lib/use-pdf-suggestions";
import { useReadingQuestions } from "./lib/use-reading-questions";
import { apiJSON } from "./lib/api";
import { ConnectionSettings } from "./components/ConnectionSettings";
import { ConversationPromptSettings } from "./components/ConversationPromptSettings";
import { AppearanceSettings } from "./components/AppearanceSettings";
import { WebResearchConnection } from "./components/WebResearchConnection";
import { McpConnections } from "./components/McpConnections";
import { NotebookActions } from "./components/NotebookActions";
import { NotebookLibrary } from "./components/NotebookLibrary";
import type { AnswerMode } from "./components/AnswerMode";
import { WorkspaceTabs } from "./components/WorkspaceTabs";
import { AssistantPanel } from "./components/AssistantPanel";
import { modelName, useAppearance } from "./lib/appearance";
import {
  readConversationPrompts,
  saveConversationPrompts,
} from "./lib/conversation-prompts";
import type { ConversationPrompts } from "./conversation-prompt-types";
import { NotebookSearch } from "./components/NotebookSearch";
import { WorkspaceSearch } from "./components/WorkspaceSearch";
import { searchableNotes, type SearchNote } from "./lib/search-notes";
import { passageAction, passageTitle } from "./lib/passage-label";
import type {
  AIStatus,
  Annotation,
  Message,
  Notebook,
  Source,
  StudyArtifact,
  Citation,
  PassageNote,
  Rect,
} from "./types";

const AgentPanel = lazy(() =>
  import("./components/AgentPanel").then(({ AgentPanel }) => ({
    default: AgentPanel,
  })),
);
const MathRenderer = lazy(() => import("./components/MathMarkdown"));
const NotebookGraph = lazy(() =>
  import("./components/NotebookGraph").then(({ NotebookGraph }) => ({
    default: NotebookGraph,
  })),
);
const StudyStudio = lazy(() =>
  import("./components/StudyStudio").then(({ StudyStudio }) => ({
    default: StudyStudio,
  })),
);

function MathMarkdown(props: ComponentProps<typeof MathRenderer>) {
  return (
    <Suspense fallback={<p role="status">Rendering answer…</p>}>
      <MathRenderer {...props} />
    </Suspense>
  );
}

type VoiceRecognitionAlternative = { transcript: string };
type VoiceRecognitionResult = ArrayLike<VoiceRecognitionAlternative>;
type VoiceRecognitionEvent = { results: ArrayLike<VoiceRecognitionResult> };
type VoiceRecognitionError = { error: string };
type VoiceRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: VoiceRecognitionEvent) => void) | null;
  onerror: ((event: VoiceRecognitionError) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type VoiceRecognitionConstructor = new () => VoiceRecognitionLike;

type AnswerDestination =
  | { kind: "notebook"; notebookId: string }
  | { kind: "passage"; notebookId: string; noteId: string };

function answerTurn(
  question: string,
  userMetadata?: Pick<Message, "originalPrompt">,
  answerMetadata?: Pick<Message, "showPages">,
): { user: Message; answer: Message } {
  return {
    user: {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
      ...userMetadata,
    },
    answer: {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      citations: [],
      incomplete: true,
      ...answerMetadata,
    },
  };
}

function chatHistory(messages: Message[]) {
  return messages
    .filter((message) => message.content && !message.incomplete)
    .slice(-12)
    .map(({ role, content }) => ({ role, content: content.slice(0, 16000) }));
}

function getVoiceRecognitionConstructor():
  VoiceRecognitionConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  const speechWindow = window as Window & {
    SpeechRecognition?: VoiceRecognitionConstructor;
    webkitSpeechRecognition?: VoiceRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}

function SavedAnswerCard({
  number,
  question,
  answer,
  sources,
  passage,
  onCitation,
  onEdit,
  notesText,
}: {
  notesText: string;
  onEdit: (text: string) => void;
  number: number;
  question: Message;
  answer: Message;
  sources: Source[];
  passage?: PassageNote;
  onCitation: (citation: Citation) => void;
}) {
  const prompt =
    (question.originalPrompt ?? question.content)
      .split("\n\nSelected passage from ")[0]
      .trim() || "Saved answer";
  const citations = availableCitations(
    citedExcerpts(answer.content, answer.citations ?? []),
    sources,
  );

  return (
    <details className="saved-answer-card" id={`saved-answer-${answer.id}`}>
      <summary>
        <span className="saved-answer-index">
          {String(number).padStart(2, "0")}
        </span>
        <span className="saved-answer-summary">
          <small>
            {passage
              ? `${passageAction(prompt)} · ${sources.find((source) => source.id === passage.sourceId)?.kind === "pptx" ? "Slide" : "Page"} ${passage.page}`
              : `Saved answer ${number}`}
          </small>
          <strong>
            {passage ? passageTitle(prompt, passage.quote) : prompt}
          </strong>
          <span>
            {citations.length
              ? `${citations.length} cited ${citations.length === 1 ? "page" : "pages"}`
              : "Saved from your conversation"}
          </span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="saved-answer-detail">
        {passage && (
          <div className="saved-answer-passage">
            <span>Cited a passage</span>
            <blockquote>{passage.quote}</blockquote>
          </div>
        )}
        <div className="saved-answer-question">
          <span>Question</span>
          <p>{prompt}</p>
        </div>
        <div className="saved-answer-response message assistant">
          <span className="saved-answer-label">Answer</span>
          <AnswerEditor message={answer} onSave={onEdit} savedNotes={notesText}>
            <MathMarkdown
              components={{
                a: ({ href, children }) => {
                  const citation = href?.startsWith("#citation-")
                    ? citations.find(
                        (item) => item.id === Number(href.slice(10)),
                      )
                    : undefined;
                  return citation ? (
                    <button
                      className="inline-citation"
                      onClick={() => onCitation(citation)}
                    >
                      {children}
                    </button>
                  ) : href?.startsWith("#citation-") ? (
                    <span>{children} (source unavailable)</span>
                  ) : (
                    <a href={href} target="_blank" rel="noreferrer">
                      {children}
                    </a>
                  );
                },
              }}
            >
              {citationMarkdown(answer.content, citations)}
            </MathMarkdown>
          </AnswerEditor>
          {!!citations.length && (
            <div className="citation-list">
              {citations.map((citation) => (
                <button
                  key={`${citation.sourceId}:${citation.page}`}
                  title={citation.text}
                  onClick={() => onCitation(citation)}
                >
                  <span>{citation.id}</span>
                  {citation.sourceName
                    .replace(/\.(pdf|pptx)$/i, "")
                    .slice(0, 20)}
                  <small>
                    {sources.find((source) => source.id === citation.sourceId)
                      ?.kind === "pptx"
                      ? "Slide"
                      : "Page"}{" "}
                    {citation.page}
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

const singlePane = window.matchMedia("(max-width: 700px)");

export default function App() {
  const { theme, setTheme } = useAppearance();
  const [focusedArtifactId, setFocusedArtifactId] = useState("");
  const [compactLayout, setCompactLayout] = useState(
    () => window.matchMedia("(max-width: 960px)").matches,
  );
  const [mobile, setMobile] = useState(singlePane.matches);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("nemodoc-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const sidebarLauncher = useRef<HTMLButtonElement>(null);
  const sidebarCloser = useRef<HTMLButtonElement>(null);
  const returnSidebarFocus = useRef(false);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]),
    [sources, setSources] = useState<Source[]>([]),
    [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [activeId, setActiveId] = useState(""),
    [sourceId, setSourceId] = useState(""),
    [page, setPage] = useState(1);
  const [navigationKey, setNavigationKey] = useState(0);
  const [artifacts, setArtifacts] = useState<StudyArtifact[]>([]);
  const [searchNotebook, setSearchNotebook] = useState<string>();
  const [contentsHost, setContentsHost] = useState<HTMLDivElement | null>(null);
  const [readingNoteId, setReadingNoteId] = useState<string>();
  const [searchNoteTarget, setSearchNoteTarget] = useState<string>();
  const [evidence, setEvidence] = useState<{
    page: number;
    text: string;
    key: number;
  }>();
  const [compareId, setCompareId] = useState(""),
    [comparePage, setComparePage] = useState(1);
  const activeNavigation = useRef({ activeId, sourceId });
  activeNavigation.current = { activeId, sourceId };
  const [retrievalInfo, setRetrievalInfo] = useState("");
  const [ocrBusy, setOcrBusy] = useState(false),
    [ocrError, setOcrError] = useState("");
  const [visual, setVisual] = useState<{
    image: string;
    sourceId: string;
    page: number;
  }>();
  const featureAbort = useRef<AbortController>(null);
  const [creatingCard, setCreatingCard] = useState(false);
  const cardAbort = useRef<AbortController>(null);
  const [annotationFilter, setAnnotationFilter] = useState("");
  const [notesView, setNotesView] = useState<
    "answers" | "highlights" | "scratchpad"
  >("answers");
  const undoStack = useRef<Annotation[][]>([]),
    redoStack = useRef<Annotation[][]>([]);
  const lastEdit = useRef({ key: "", time: 0 });
  const backupInput = useRef<HTMLInputElement>(null);
  const [enabled, setEnabled] = useState<Set<string>>(new Set()),
    [tab, setTab] = useState<"chat" | "notes" | "studio" | "agent" | "graph">(
      "chat",
    );
  const [status, setStatus] = useState<AIStatus>({
    configured: false,
    model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    local: false,
  });
  const [settingsSection, setSettingsSection] = useState<
    "general" | "search" | "mcp" | "conversation"
  >("general");
  const [conversationPrompts, setConversationPrompts] =
    useState<ConversationPrompts>(readConversationPrompts);
  const [conversationPromptSaveError, setConversationPromptSaveError] =
    useState(false);
  const [noteCitation, setNoteCitation] = useState<Citation>();
  const [modal, setModal] = useState<
      "settings" | "new" | "library" | "help" | null
    >(null),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState("");
  const [ready, setReady] = useState(false),
    [importing, setImporting] = useState(""),
    [filter, setFilter] = useState("");
  const createNotebookOnLaunch = useRef(
    new URLSearchParams(window.location.search).get("create") === "notebook",
  );
  const requestedNotebookOnLaunch = useRef(
    new URLSearchParams(window.location.search).get("notebook") ?? "",
  );
  const [toast, setToast] = useState<{ message: string; undo?: () => void }>(),
    [saveError, setSaveError] = useState("");
  const [draft, setDraft] = useState(""),
    [chatError, setChatError] = useState(""),
    [busy, setBusy] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const voiceRecognition = useRef<VoiceRecognitionLike | null>(null);
  const [streamingMessageId, setStreamingMessageId] = useState("");
  const [context, setContext] = useState<{
      quote: string;
      sourceId: string;
      page: number;
      anchorY?: number;
      rects?: Rect[];
    }>(),
    [selectedAnnotation, setSelectedAnnotation] = useState<string>();
  const [sidebarOpen, setSidebarOpen] = useState(false),
    [panelOpen, setPanelOpen] = useState(() => {
      try {
        return (
          !singlePane.matches &&
          localStorage.getItem("nemodoc-assistant-open") !== "false"
        );
      } catch {
        return false;
      }
    });
  const [marginOffset, setMarginOffset] = useState(46);
  const readingArea = useRef<HTMLDivElement>(null);
  const [marginAnchor, setMarginAnchor] = useState<{
    sourceId: string;
    page: number;
    text: string;
  }>();
  const [passageScrollTarget, setPassageScrollTarget] = useState<string>();
  const trackPassage = useCallback((y: number) => {
    const area = readingArea.current?.getBoundingClientRect();
    if (area)
      setMarginOffset(Math.max(46, Math.min(area.height - 180, y - area.top)));
  }, []);
  const [answerMode, setAnswerMode] = useState<AnswerMode>("quick");
  const [topicNoteNext, setTopicNoteNext] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const chatDock = useRef<HTMLDivElement>(null),
    chatLauncher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null),
    composer = useRef<HTMLTextAreaElement>(null),
    chatBottom = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController>(null);
  const activeNotebookRef = useRef(activeId);
  activeNotebookRef.current = activeId;
  const importingRef = useRef(false);
  const notebook = notebooks.find((n) => n.id === activeId);
  const savedAnswers = (notebook?.messages ?? []).flatMap((answer, index) => {
    if (answer.role !== "assistant" || !answer.savedToNotes) return [];
    const question = (notebook?.messages ?? [])
      .slice(0, index)
      .reverse()
      .find((message) => message.role === "user");
    return question ? [{ answer, question }] : [];
  });
  const activePassageNote = notebook?.passageNotes?.find((note) => note.active);
  const passageMessageIds = new Set(
    (notebook?.passageNotes ?? [])
      .filter((note) => !note.topic)
      .flatMap((note) => note.messages.map((message) => message.id)),
  );
  const generalConversationMessages = (notebook?.messages ?? []).filter(
    (message) => !passageMessageIds.has(message.id),
  );
  const panelMessages =
    activePassageNote?.messages ?? generalConversationMessages;
  const notebookSources = useMemo(
    () => sources.filter((s) => s.notebookId === activeId),
    [sources, activeId],
  );
  const source = notebookSources.find((s) => s.id === sourceId);
  const notebookAnnotations = useMemo(
    () =>
      annotations.filter((a) =>
        notebookSources.some((s) => s.id === a.sourceId),
      ),
    [annotations, notebookSources],
  );
  const notes = useMemo(
    () => (notebook ? searchableNotes(notebook, notebookAnnotations) : []),
    [notebook, notebookAnnotations],
  );
  const readingNote = notes.find((note) => note.id === readingNoteId);
  const filteredAnnotations = notebookAnnotations
    .filter(
      (annotation) =>
        !annotationFilter ||
        `${annotation.quote} ${annotation.note} ${(annotation.tags ?? []).join(" ")} ${annotation.kind ?? "highlight"}`
          .toLowerCase()
          .includes(annotationFilter.toLowerCase()),
    )
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt);
  const activeAnnotation = notebookAnnotations.find(
    (a) => a.id === selectedAnnotation,
  );
  const enabledSources = notebookSources.filter((s) => enabled.has(s.id));
  const suggestions = usePdfSuggestions(sources, status.configured, setSources);
  const autoSummaries = useRef(new Set<string>());
  const onSummariesSaved = useCallback(
    (id: string, pages: string[], summaries: Record<string, string>) => {
      setSources((list) =>
        list.map((item) =>
          item.id === id && item.pages === pages
            ? {
                ...item,
                sectionSummaries: { ...item.sectionSummaries, ...summaries },
              }
            : item,
        ),
      );
    },
    [],
  );
  const pdf =
    source?.kind === "pdf" && enabled.has(source.id) ? source : undefined;
  const readingQuestions = useReadingQuestions(
    readingNote ? undefined : pdf,
    page,
    status.configured,
    panelOpen && suggestionsOpen,
    suggestions,
  );
  const questionPrompts = readingQuestions.chatQuestions?.map((question) => [
    question,
    question,
  ]);
  const preparingQuestions = readingQuestions.preparing;
  const generatingMessage = readingQuestions.section
    ? "Generating questions from this section…"
    : "Generating questions from this PDF…";
  useEffect(() => () => cardAbort.current?.abort(), [activeId]);
  const voiceInputAvailable = Boolean(getVoiceRecognitionConstructor());
  useEffect(
    () => () => {
      voiceRecognition.current?.stop();
    },
    [],
  );
  useEffect(() => {
    if (
      !searchNoteTarget ||
      searchNotebook !== undefined ||
      tab !== "notes" ||
      !panelOpen
    )
      return;
    const target = document.getElementById(searchNoteTarget);
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: "nearest" });
    setSearchNoteTarget(undefined);
  }, [searchNoteTarget, searchNotebook, tab, panelOpen, notesView]);
  const sidebarVisible = compactLayout ? sidebarOpen : !sidebarCollapsed;
  const closeSidebar = () => {
    returnSidebarFocus.current = true;
    if (compactLayout) setSidebarOpen(false);
    else setSidebarCollapsed(true);
  };
  const openConversation = () => {
    if (activePassageNote)
      setPassageNote(activeId, activePassageNote.id, (note) => ({
        ...note,
        active: false,
        collapsed: true,
      }));
    setMarginAnchor(undefined);
    setContext(undefined);
    setMarginOffset(46);
    setTab("chat");
    setPanelOpen(true);
  };
  useEffect(() => {
    if (compactLayout && sidebarVisible) sidebarCloser.current?.focus();
    else if (!sidebarVisible && returnSidebarFocus.current) {
      returnSidebarFocus.current = false;
      sidebarLauncher.current?.focus();
    }
  }, [compactLayout, sidebarVisible]);
  useEffect(() => {
    const updateLayout = () => setMobile(singlePane.matches);
    singlePane.addEventListener("change", updateLayout);
    return () => singlePane.removeEventListener("change", updateLayout);
  }, []);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 960px)");
    const resize = () => {
      setCompactLayout(query.matches);
      setSidebarOpen(false);
    };
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(
        "nemodoc-sidebar-collapsed",
        String(sidebarCollapsed),
      );
    } catch {
      /* Optional preference. */
    }
  }, [sidebarCollapsed]);
  const notify = (message: string, undo?: () => void) =>
    setToast({ message, undo });
  const reportStorageError = () => {
    setSaveError(
      "Browser storage is full or unavailable. Export your notes before refreshing.",
    );
  };
  useEffect(() => {
    let alive = true;
    (async () => {
      const saved = await storage.read();
      // Update only bundled defaults; preserve renamed notebooks and user content.
      const sample = saved.notebooks.find(
        (item) =>
          item.id === "welcome" && item.title === "The thoughtful interface",
      );
      if (sample) {
        sample.title = "Sample notebook";
        if (sample.description === "A small collection of big ideas.")
          sample.description = "";
        await storage.notebook(sample);
      }
      if (!saved.notebooks.length) {
        const { createDemo } = await import("./lib/demo");
        const demo = await createDemo();
        await storage.restore({
          notebooks: [demo.notebook],
          sources: demo.sources,
          annotations: [],
          artifacts: [],
        });
        saved.notebooks = [demo.notebook];
        saved.sources = demo.sources;
      }
      if (!alive) return;
      setNotebooks(saved.notebooks);
      setSources(saved.sources);
      setAnnotations(saved.annotations);
      setArtifacts(saved.artifacts);
      let rememberedNotebook = "",
        rememberedSource = "";
      try {
        rememberedNotebook = localStorage.getItem("nemodoc-notebook") ?? "";
        rememberedSource = localStorage.getItem("nemodoc-source") ?? "";
      } catch {
        /* IndexedDB remains the primary store. */
      }
      const requestedNotebook = saved.notebooks.find(
        (n) => n.id === requestedNotebookOnLaunch.current,
      )?.id;
      const active =
        requestedNotebook ??
        (createNotebookOnLaunch.current
          ? ""
          : (saved.notebooks.find((n) => n.id === rememberedNotebook)?.id ??
            saved.notebooks[0].id));
      setActiveId(active);
      const activeSources = saved.sources.filter(
        (s) => s.notebookId === active,
      );
      const resumedSource =
        activeSources.find((s) => s.id === rememberedSource) ??
        activeSources[0];
      setSourceId(resumedSource?.id ?? "");
      setPage(resumedSource?.readingState?.page ?? 1);
      setEnabled(new Set(saved.sources.map((s) => s.id)));
      setReady(true);
    })().catch(() => {
      if (alive) {
        setSaveError(
          "Unable to open local storage. Allow site storage in your browser, then reload.",
        );
        setReady(true);
      }
    });
    fetch("/api/status")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => {});
    return () => {
      alive = false;
      abort.current?.abort();
      featureAbort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const url = new URL(window.location.href);
    const openCreateDialog = url.searchParams.get("create") === "notebook";
    const hasNotebookTarget = url.searchParams.has("notebook");
    if (!openCreateDialog && !hasNotebookTarget) return;
    url.searchParams.delete("create");
    url.searchParams.delete("notebook");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    if (openCreateDialog) setModal("new");
  }, [ready]);
  useEffect(() => {
    if (!ready || (createNotebookOnLaunch.current && !activeId)) return;
    try {
      localStorage.setItem("nemodoc-notebook", activeId);
      localStorage.setItem("nemodoc-source", sourceId);
    } catch {
      /* Reading remains available with localStorage disabled. */
    }
  }, [activeId, sourceId, ready]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(
      () => setToast(undefined),
      toast.undo ? 10000 : 5000,
    );
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (tab === "chat" && panelOpen)
      chatBottom.current?.scrollIntoView({ block: "nearest" });
  }, [notebook?.messages, tab, panelOpen]);
  useEffect(() => {
    if (!passageScrollTarget || tab !== "chat" || !panelOpen) return;
    document
      .getElementById(`chat-message-${passageScrollTarget}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
    setPassageScrollTarget(undefined);
  }, [passageScrollTarget, notebook?.messages, tab, panelOpen]);
  useEffect(() => setSuggestionsOpen(false), [activeId]);
  useEffect(() => {
    if (!ready || !chatDock.current) return;
    const dock = chatDock.current;
    const measure = () =>
      dock
        .closest<HTMLElement>(".workspace")
        ?.style.setProperty(
          "--chat-dock-height",
          `${dock.getBoundingClientRect().height}px`,
        );
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    measure();
    return () => observer.disconnect();
  }, [ready]);
  useEffect(() => {
    if (!suggestionsOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!chatDock.current?.contains(event.target as Node))
        setSuggestionsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSuggestionsOpen(false);
        chatDock.current
          ?.querySelector<HTMLButtonElement>(
            '[aria-controls="chat-suggestions"]',
          )
          ?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [suggestionsOpen]);
  const closeAssistant = () => {
    setPanelOpen(false);
    setSuggestionsOpen(false);
    chatLauncher.current?.focus();
  };
  useEffect(() => {
    try {
      if (!singlePane.matches)
        localStorage.setItem("nemodoc-assistant-open", String(panelOpen));
    } catch {
      /* Optional preference. */
    }
  }, [panelOpen]);
  const chooseSuggestion = (question: string) => {
    setDraft(question);
    setSuggestionsOpen(false);
    composer.current?.focus();
  };
  const updateNotebook = (value: Notebook) => {
    setNotebooks((list) => list.map((n) => (n.id === value.id ? value : n)));
    void storage.notebook(value).catch(reportStorageError);
  };
  const updateConversationPrompts = (value: ConversationPrompts) => {
    setConversationPrompts(value);
    try {
      saveConversationPrompts(value);
      setConversationPromptSaveError(false);
    } catch {
      setConversationPromptSaveError(true);
    }
  };
  const openNotebook = (id: string) => {
    setReadingNoteId(undefined);
    abort.current?.abort();
    setActiveId(id);
    const resumed = sources.find((s) => s.notebookId === id);
    setSourceId(resumed?.id ?? "");
    setPage(resumed?.readingState?.page ?? 1);
    setCompareId("");
    setVisual(undefined);
    setEvidence(undefined);
    featureAbort.current?.abort();
    setContext(undefined);
    setSelectedAnnotation(undefined);
    setChatError("");
    setSidebarOpen(false);
    setModal(null);
  };
  const revealReader = () => {
    setSidebarOpen(false);
    if (singlePane.matches) setPanelOpen(false);
  };
  const openSource = (id: string, pageNumber?: number) => {
    setReadingNoteId(undefined);
    setMarginAnchor(undefined);
    setMarginOffset(46);
    setSourceId(id);
    setPage(
      pageNumber ?? sources.find((s) => s.id === id)?.readingState?.page ?? 1,
    );
    setNavigationKey((key) => key + 1);
    setContext(undefined);
    revealReader();
    setEvidence(undefined);
  };
  const showCitation = (c: Citation) => {
    if (c.sourceId === "notes:" + activeId) {
      setNoteCitation(c);
      return;
    }
    if (!sources.some((s) => s.id === c.sourceId)) {
      notify("This source has been removed from the notebook.");
      return;
    }
    openSource(c.sourceId, c.page);
    setMarginAnchor({ sourceId: c.sourceId, page: c.page, text: c.text });
    setEvidence({ page: c.page, text: c.text, key: Date.now() });
  };
  const saveArtifact = (a: StudyArtifact) => {
    setArtifacts((list) =>
      list.some((x) => x.id === a.id)
        ? list.map((x) => (x.id === a.id ? a : x))
        : [...list, a],
    );
    void storage.artifact(a).catch(reportStorageError);
  };
  const deleteArtifact = (id: string) => {
    const value = artifacts.find((a) => a.id === id);
    setArtifacts((list) => list.filter((a) => a.id !== id));
    void storage.removeArtifact(id).catch(reportStorageError);
    if (value) notify("Study material deleted", () => saveArtifact(value));
  };
  const createFlashcard = async (
    target: Source,
    quote: string,
    pageNumber: number,
  ) => {
    if (creatingCard) return;
    const controller = new AbortController();
    cardAbort.current = controller;
    setCreatingCard(true);
    notify("Creating a flashcard from your selection…");
    try {
      const card = await apiJSON<{ question: string; answer: string }>(
        "/api/flashcard",
        { quote },
        controller.signal,
      );
      if (
        controller.signal.aborted ||
        target.notebookId !== activeNotebookRef.current
      )
        return;
      const id = crypto.randomUUID();
      saveArtifact({
        id,
        notebookId: target.notebookId,
        createdAt: Date.now(),
        kind: "flashcards",
        title: card.question.slice(0, 120),
        content: "",
        items: [{ ...card, citationIds: [1] }],
        citations: [
          {
            id: 1,
            sourceId: target.id,
            sourceName: target.name,
            page: pageNumber,
            text: quote,
          },
        ],
      });
      setFocusedArtifactId(id);
      setTab("studio");
      setPanelOpen(true);
      notify("Flashcard saved in Study Studio");
    } catch (error) {
      if (!controller.signal.aborted) notify((error as Error).message);
    } finally {
      setCreatingCard(false);
    }
  };
  const recognizePage = async (
    target: Source,
    number: number,
    image: string,
  ) => {
    if (ocrBusy) return;
    const controller = new AbortController();
    featureAbort.current = controller;
    setOcrBusy(true);
    setOcrError("");
    try {
      const result = await apiJSON<{
        text: string;
        regions: (import("./types").Rect & { text: string })[];
      }>("/api/ocr", { image }, controller.signal);
      // Merge into the latest source to retain bookmarks and navigation saved during OCR.
      setSources((list) =>
        list.map((s) => {
          if (s.id !== target.id) return s;
          const pages = [...s.pages];
          const old = s.ocr?.[number]?.text;
          const original = old
            ? pages[number - 1].replace(old, "").trim()
            : pages[number - 1];
          pages[number - 1] = [original, result.text]
            .filter(Boolean)
            .join("\n\n");
          const updated = {
            ...s,
            pages,
            suggestedQuestions: undefined,
            sectionQuestions: undefined,
            sectionSummaries: undefined,
            ocr: { ...s.ocr, [number]: result },
          };
          void storage
            .updateSource(s.id, {
              pages,
              ocr: updated.ocr,
              suggestedQuestions: undefined,
              sectionQuestions: undefined,
              sectionSummaries: undefined,
            })
            .catch(reportStorageError);
          return updated;
        }),
      );
      if (target.kind === "pdf") suggestions.enqueue(target.id);
      notify("Page text recognized, saved, and ready to search.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setOcrError((e as Error).message);
    } finally {
      setOcrBusy(false);
    }
  };
  const askImage = (target: Source, number: number, image: string) => {
    setVisual({ image, sourceId: target.id, page: number });
    setContext(undefined);
    setTab("chat");
    setPanelOpen(true);
    setDraft("Explain the chart, table, or diagram on this page.");
    setTimeout(() => composer.current?.focus(), 80);
  };
  const changeAnnotations = (next: Annotation[], mergeKey = "") => {
    if (
      !mergeKey ||
      lastEdit.current.key !== mergeKey ||
      Date.now() - lastEdit.current.time > 800
    ) {
      undoStack.current.push(annotations);
      if (undoStack.current.length > 100) undoStack.current.shift();
    }
    lastEdit.current = { key: mergeKey, time: Date.now() };
    redoStack.current = [];
    void storage
      .replaceAnnotations(annotations, next)
      .catch(reportStorageError);
    setAnnotations(next);
  };
  const undoAnnotation = () => {
    const previous = undoStack.current.pop();
    if (!previous) return;
    redoStack.current.push(annotations);
    void storage
      .replaceAnnotations(annotations, previous)
      .catch(reportStorageError);
    setAnnotations(previous);
    lastEdit.current.key = "";
  };
  const redoAnnotation = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(annotations);
    void storage
      .replaceAnnotations(annotations, next)
      .catch(reportStorageError);
    setAnnotations(next);
  };
  const updateSource = (
    id: string,
    patch: Partial<Pick<Source, "readingState" | "bookmarks" | "pageAspects">>,
  ) => {
    setSources((list) =>
      list.map((source) =>
        source.id === id ? { ...source, ...patch } : source,
      ),
    );
    void storage.updateSource(id, patch).catch(reportStorageError);
  };
  const addAnnotation = (value: Annotation) => {
    changeAnnotations([...annotations, value]);
    setNotesView("highlights");
    notify("Highlight saved to your notebook");
  };
  const editAnnotation = (value: Annotation) => {
    changeAnnotations(
      annotations.map((a) => (a.id === value.id ? value : a)),
      value.id,
    );
  };
  const selectAnnotation = (value: Annotation) => {
    setSelectedAnnotation(value.id);
    setNotesView("highlights");
    setTab("notes");
    setPanelOpen(true);
  };
  const addFiles = async (files: FileList | File[]) => {
    if (!notebook || importingRef.current) return;
    importingRef.current = true;
    const targetNotebook = notebook.id;
    for (const file of Array.from(files)) {
      try {
        const imported = await importDocument(
          file,
          targetNotebook,
          setImporting,
        );
        await storage.source(imported);
        if (imported.kind === "pdf" && status.configured)
          autoSummaries.current.add(imported.id);
        setSources((list) => [...list, imported]);
        if (imported.kind === "pdf") suggestions.enqueue(imported.id);
        setEnabled((prev) => new Set([...prev, imported.id]));
        if (activeNotebookRef.current === targetNotebook) {
          setReadingNoteId(undefined);
          setSourceId(imported.id);
          setPage(1);
        }
        notify(`${file.name} added`);
      } catch (error) {
        notify(
          error instanceof Error
            ? error.message
            : "Could not import this document.",
        );
      }
    }
    setImporting("");
    importingRef.current = false;
    if (input.current) input.current.value = "";
  };
  const createNotebook = async () => {
    if (!title.trim()) return;
    const value: Notebook = {
      id: crypto.randomUUID(),
      title: title.trim(),
      description: description.trim(),
      createdAt: Date.now(),
      notes: "",
      messages: [],
    };
    try {
      await storage.notebook(value);
      setNotebooks((list) => [...list, value]);
      setActiveId(value.id);
      setSourceId("");
      setPage(1);
      setTitle("");
      setDescription("");
      setModal(null);
      setContext(undefined);
      setChatError("");
      setSidebarOpen(false);
    } catch {
      reportStorageError();
    }
  };
  const removingSources = useRef(new Set<string>());
  const removeSource = async (value: Source) => {
    if (removingSources.current.has(value.id)) return;
    removingSources.current.add(value.id);
    abort.current?.abort();
    let revoked = false;
    try {
      await apiJSON("/api/agent/sources/revoke", {
        id: value.id,
        notebookId: value.notebookId,
      });
      revoked = true;
      const removed = await storage.removeSource(value.id);
      if (!removed) return;
      if (activeNavigation.current.activeId === value.notebookId)
        abort.current?.abort();
      setSources((list) => list.filter((s) => s.id !== value.id));
      setAnnotations((list) => list.filter((a) => a.sourceId !== value.id));
      setNotebooks((list) =>
        list.map((item) =>
          item.id === value.notebookId
            ? {
                ...item,
                notes: removed.notebook.notes,
                notesUpdatedAt: removed.notebook.notesUpdatedAt,
                passageNotes: removed.notebook.passageNotes,
              }
            : item,
        ),
      );
      undoStack.current = [];
      redoStack.current = [];
      setCompareId((id) => (id === value.id ? "" : id));
      if (
        activeNavigation.current.activeId === value.notebookId &&
        activeNavigation.current.sourceId === value.id
      )
        openSource(notebookSources.find((s) => s.id !== value.id)?.id ?? "");
      let restoring = false;
      notify("Source removed; notes preserved; agent access revoked", () => {
        if (restoring) return;
        restoring = true;
        void (async () => {
          const restored = await storage.restoreSource(removed);
          setSources((list) => [
            ...list.filter((source) => source.id !== value.id),
            removed.source,
          ]);
          setAnnotations((list) => [
            ...list.filter((annotation) => annotation.sourceId !== value.id),
            ...removed.annotations,
          ]);
          setNotebooks((list) =>
            list.map((item) =>
              item.id === value.notebookId
                ? {
                    ...item,
                    notes: restored.notes,
                    notesUpdatedAt: restored.notesUpdatedAt,
                    passageNotes: restored.passageNotes,
                  }
                : item,
            ),
          );
          notify("Source restored. Share it again in Agent to renew access.");
        })()
          .catch(reportStorageError)
          .finally(() => {
            restoring = false;
          });
      });
    } catch (error) {
      setSaveError(
        revoked
          ? "Agent access was revoked, but browser storage could not remove the source. It remains in this notebook. Try removing it again."
          : `The source remains in this notebook because agent access could not be revoked. ${error instanceof Error ? error.message : "Try again."}`,
      );
    } finally {
      removingSources.current.delete(value.id);
    }
  };
  const removeAnnotation = async (value: Annotation) => {
    try {
      changeAnnotations(annotations.filter((a) => a.id !== value.id));
      setSelectedAnnotation(undefined);
      notify("Highlight removed", () => {
        addAnnotation(value);
      });
    } catch {
      reportStorageError();
    }
  };
  const backupNotebook = async () => {
    if (!notebook) return;
    try {
      const { createBackup } = await import("./lib/backup");
      const blob = await createBackup({
        notebooks: [notebook],
        sources: notebookSources,
        annotations: notebookAnnotations,
        artifacts: artifacts.filter((a) => a.notebookId === notebook.id),
      });
      download(
        blob,
        `${notebook.title.replace(/[^\p{L}\p{N} -]/gu, "") || "Notebook"} - backup.zip`,
      );
      notify("Complete notebook backup downloaded");
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "Unable to create this backup. Try again.",
      );
    }
  };
  const restoreNotebook = async (file: File) => {
    try {
      const { readBackup } = await import("./lib/backup");
      const restored = await readBackup(file);
      await storage.restore(restored);
      setNotebooks((list) => [...list, ...restored.notebooks]);
      setSources((list) => [...list, ...restored.sources]);
      setAnnotations((list) => [...list, ...restored.annotations]);
      setArtifacts((list) => [...list, ...restored.artifacts]);
      setEnabled(
        (prev) => new Set([...prev, ...restored.sources.map((s) => s.id)]),
      );
      notify(`${restored.notebooks.length} notebook restored`);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not restore this backup.");
    }
    if (backupInput.current) backupInput.current.value = "";
  };
  const exportNotes = () => {
    if (!notebook) return;
    const text = exportNotebookNotes(
      notebook,
      notebookAnnotations,
      notebookSources,
    );
    download(
      new Blob([text], { type: "text/markdown" }),
      `${notebook.title.replace(/[^\p{L}\p{N} -]/gu, "") || "Notebook"} - notes.md`,
    );
    notify("Notebook notes exported");
  };
  const editAnswer = (answerId: string, content: string) => {
    if (!notebook || answerId === streamingMessageId) return;
    const target = notebook.id;
    setNotebooks((list) =>
      list.map((current) => {
        if (current.id !== target) return current;
        const changed = editNotebookAnswer(current, answerId, content, sources);
        if (!changed) return current;
        void storage.notebook(changed.notebook).catch(reportStorageError);
        return changed.notebook;
      }),
    );
  };
  const saveAnswer = (answerId: string) => {
    if (!notebook || answerId === streamingMessageId) return;
    const target = notebook.id;
    setNotebooks((list) =>
      list.map((current) => {
        if (current.id !== target) return current;
        const saved = saveAnswerToNotes(
          current.notes,
          current.messages,
          answerId,
          sources.filter((source) => source.notebookId === target),
          current.passageNotes?.find((note) =>
            note.messages.some((message) => message.id === answerId),
          ),
        );
        if (!saved) return current;
        const updated = {
          ...current,
          ...saved,
          notesUpdatedAt: Date.now(),
          passageNotes: (current.passageNotes ?? []).map((note) => ({
            ...note,
            messages: note.messages.map((message) =>
              message.id === answerId
                ? {
                    ...message,
                    ...saved.messages.find((m) => m.id === answerId),
                  }
                : message,
            ),
          })),
        };
        void storage.notebook(updated).catch(reportStorageError);
        return updated;
      }),
    );
  };
  const saveResearch = async (
    run: WorkflowRun | import("./agent-types").AgentRun,
    history?: import("./agent-types").AgentRun[],
  ) => {
    const current = notebooks.find((n) => n.id === run.notebookId);
    if (!current)
      throw new Error("Open the original notebook before saving this report.");
    const updated = saveResearchToNotes(current, run, sources, history);
    if (!updated) return;
    await storage.notebook(updated);
    setNotebooks((list) =>
      list.map((n) => {
        if (n.id !== updated.id) return n;
        const merged = saveResearchToNotes(n, run, sources, history);
        if (!merged) return n;
        void storage.notebook(merged).catch(reportStorageError);
        return merged;
      }),
    );
    notify("Research report saved to Notes");
  };
  const setPassageNote = (
    notebookId: string,
    noteId: string,
    change: (note: PassageNote) => PassageNote,
  ) => {
    setNotebooks((list) =>
      list.map((current) => {
        if (current.id !== notebookId) return current;
        const updated = {
          ...current,
          passageNotes: (current.passageNotes ?? []).map((note) =>
            note.id === noteId ? change(note) : note,
          ),
        };
        void storage.notebook(updated).catch(reportStorageError);
        return updated;
      }),
    );
  };
  const openPassageNote = (id: string) => {
    if (!notebook) return;
    const selected = notebook.passageNotes?.find((note) => note.id === id);
    if (!selected) return;
    const knownMessages = new Set(
      notebook.messages.map((message) => message.id),
    );
    const legacyMessages = selected.messages.filter(
      (message) => !knownMessages.has(message.id),
    );
    const updated = {
      ...notebook,
      messages: [...notebook.messages, ...legacyMessages],
      passageNotes: (notebook.passageNotes ?? []).map((note) => ({
        ...note,
        active: note.id === id,
        collapsed: true,
      })),
    };
    updateNotebook(updated);
    openSource(selected.sourceId, selected.page);
    setMarginAnchor({
      sourceId: selected.sourceId,
      page: selected.page,
      text: selected.quote,
    });
    setTab("chat");
    setPanelOpen(true);
    const answer = [...selected.messages]
      .reverse()
      .find((message) => message.role === "assistant");
    setPassageScrollTarget(answer?.id);
  };
  const readAnswer = (
    body: Parameters<typeof streamChat>[0],
    signal: AbortSignal,
    answer: Message,
    refresh: () => void,
  ) =>
    streamChat(
      body,
      signal,
      (text) => {
        answer.content += text;
        refresh();
      },
      (citations) => {
        answer.citations = citations;
        refresh();
      },
      (info) =>
        setRetrievalInfo(info.warning || `Sources retrieved by ${info.mode}`),
    );
  const runAnswer = async (
    destination: AnswerDestination,
    answer: Message,
    execute: (signal: AbortSignal, refresh: () => void) => Promise<void>,
  ) => {
    const refresh = (final = false, discard = false) =>
      setNotebooks((list) =>
        list.map((notebook) => {
          if (notebook.id !== destination.notebookId) return notebook;
          const next = {
            ...notebook,
            messages: updateStreamedAnswer(notebook.messages, answer, discard),
            ...(destination.kind === "passage" && {
              passageNotes: (notebook.passageNotes ?? []).map((note) =>
                note.id === destination.noteId
                  ? {
                      ...note,
                      messages: updateStreamedAnswer(note.messages, answer),
                    }
                  : note,
              ),
            }),
          };
          if (final || destination.kind === "passage")
            void storage.notebook(next).catch(reportStorageError);
          return next;
        }),
      );
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setStreamingMessageId(answer.id);
    let discard = false;
    try {
      await execute(controller.signal, refresh);
    } catch (error) {
      discard = destination.kind === "notebook" && !answer.content;
      if (error instanceof Error && error.name === "AbortError") {
        if (destination.kind === "passage") answer.cancelled = true;
      } else {
        const message =
          error instanceof Error
            ? error.message
            : destination.kind === "passage"
              ? "Unable to answer this passage question."
              : "Unable to send this question.";
        if (destination.kind === "passage") answer.error = message;
        if (
          destination.kind === "notebook" ||
          !message.toLowerCase().includes("selection could not be matched")
        )
          setChatError(message);
      }
    } finally {
      refresh(true, discard);
      abort.current = null;
      setBusy(false);
      setStreamingMessageId("");
    }
  };
  const sendPassage = async (
    question: string,
    selected: NonNullable<typeof context>,
    existing?: PassageNote,
    replaceMessageIds: string[] = [],
    promptMetadata?: Pick<Message, "originalPrompt">,
  ) => {
    if (!notebook || abort.current) return;
    setChatError("");
    setRetrievalInfo("");
    const target = notebook.id;
    const noteId = existing?.id ?? crypto.randomUUID();
    const replaced = new Set(replaceMessageIds);
    const { user, answer } = answerTurn(question, promptMetadata);
    const baseMessages = existing?.messages ?? [];
    const nextNote: PassageNote = {
      id: noteId,
      sourceId: selected.sourceId,
      page: selected.page,
      quote: selected.quote,
      rects: selected.rects ?? existing?.rects ?? [],
      question: existing?.question ?? question,
      answerMode: existing?.answerMode ?? answerMode,
      model: status.model,
      messages: [...baseMessages, user, { ...answer }],
      createdAt: existing?.createdAt ?? Date.now(),
      // A new passage starts at the standard reader/chat split. Only a
      // reopened note keeps a size or position the user chose for that note.
      card: existing?.card,
      active: true,
      collapsed: true,
    };
    const originalMessages = notebook.messages.filter(
      (message) => !replaced.has(message.id),
    );
    const initial = {
      ...notebook,
      messages: [...originalMessages, user, { ...answer }],
      passageNotes: [
        ...(notebook.passageNotes ?? [])
          .filter((note) => note.id !== noteId)
          .map((note) => ({ ...note, active: false, collapsed: true })),
        nextNote,
      ],
    };
    updateNotebook(initial);
    setMarginAnchor({
      sourceId: selected.sourceId,
      page: selected.page,
      text: selected.quote,
    });
    if (selected.anchorY !== undefined) trackPassage(selected.anchorY);
    setContext(undefined);
    setDraft("");
    setPanelOpen(true);
    setTab("chat");
    await runAnswer(
      { kind: "passage", notebookId: target, noteId },
      answer,
      async (signal, refresh) => {
        const selectedSource = sources.find(
          (item) => item.id === selected.sourceId,
        );
        await readAnswer(
          {
            question,
            answerMode: nextNote.answerMode,
            systemPrompt: conversationPrompts[nextNote.answerMode],
            selection: {
              sourceId: selected.sourceId,
              page: selected.page,
              quote: selected.quote.slice(0, 16000),
            },
            history: chatHistory(baseMessages),
            sources: selectedSource
              ? [
                  {
                    id: selectedSource.id,
                    name: selectedSource.name,
                    pages: selectedSource.pages,
                  },
                ]
              : [],
          },
          signal,
          answer,
          refresh,
        );
        answer.incomplete = false;
      },
    );
  };
  const deletePassageNote = (noteId: string) => {
    if (!notebook) return;
    const removed = notebook.passageNotes?.find((note) => note.id === noteId);
    if (!removed) return;
    const messageIds = new Set(removed.messages.map((message) => message.id));
    const removedMessages = notebook.messages.filter((message) =>
      messageIds.has(message.id),
    );
    const originalOrder = new Map(
      notebook.messages.map((message, index) => [message.id, index]),
    );
    const noteIndex = (notebook.passageNotes ?? []).findIndex(
      (note) => note.id === noteId,
    );
    const updated = {
      ...notebook,
      messages: notebook.messages.filter(
        (message) => !messageIds.has(message.id),
      ),
      passageNotes: (notebook.passageNotes ?? []).filter(
        (note) => note.id !== noteId,
      ),
    };
    updateNotebook(updated);
    if (activePassageNote?.id === noteId) setMarginAnchor(undefined);
    notify("Passage and answer deleted", () =>
      setNotebooks((list) =>
        list.map((current) => {
          if (current.id !== notebook.id) return current;
          if ((current.passageNotes ?? []).some((note) => note.id === noteId))
            return current;
          const currentOrder = new Map(
            current.messages.map((message, index) => [message.id, index]),
          );
          const messages = [...current.messages, ...removedMessages].sort(
            (left, right) => {
              const leftOrder =
                originalOrder.get(left.id) ??
                notebook.messages.length + (currentOrder.get(left.id) ?? 0);
              const rightOrder =
                originalOrder.get(right.id) ??
                notebook.messages.length + (currentOrder.get(right.id) ?? 0);
              return leftOrder - rightOrder;
            },
          );
          const passageNotes = [...(current.passageNotes ?? [])];
          passageNotes.splice(
            Math.min(noteIndex, passageNotes.length),
            0,
            removed,
          );
          const next = { ...current, messages, passageNotes };
          void storage.notebook(next).catch(reportStorageError);
          return next;
        }),
      ),
    );
  };
  const regeneratePassage = (noteId: string, answerId: string) => {
    if (!notebook || abort.current) return;
    const note = notebook.passageNotes?.find((item) => item.id === noteId);
    if (!note) return;
    const answerIndex = note.messages.findIndex(
      (message) => message.id === answerId,
    );
    if (answerIndex < 0) return;
    const question = note.messages
      .slice(0, answerIndex)
      .reverse()
      .find((message) => message.role === "user");
    if (!question) return;
    const replaceMessageIds = [question.id, answerId];
    const reset = {
      ...note,
      messages: note.messages.filter(
        (message) => !replaceMessageIds.includes(message.id),
      ),
      active: true,
      collapsed: true,
    };
    void sendPassage(
      question.originalPrompt ?? question.content,
      {
        sourceId: note.sourceId,
        page: note.page,
        quote: note.quote,
        rects: note.rects,
      },
      reset,
      replaceMessageIds,
      {
        originalPrompt: question.originalPrompt,
      },
    );
  };
  const toggleVoiceInput = () => {
    const activeRecognition = voiceRecognition.current;
    if (activeRecognition) {
      activeRecognition.stop();
      return;
    }
    const Recognition = getVoiceRecognitionConstructor();
    if (!Recognition) {
      setChatError("Voice input is not available in this browser.");
      return;
    }
    const recognition = new Recognition();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript)
        setDraft((current) =>
          current.trim() ? `${current.trimEnd()} ${transcript}` : transcript,
        );
    };
    recognition.onerror = ({ error }) => {
      if (voiceRecognition.current !== recognition) return;
      setChatError(
        error === "not-allowed" || error === "service-not-allowed"
          ? "Allow microphone access in your browser to use voice input."
          : "Voice input could not start. Please try again.",
      );
      voiceRecognition.current = null;
      setVoiceActive(false);
    };
    recognition.onend = () => {
      if (voiceRecognition.current === recognition)
        voiceRecognition.current = null;
      setVoiceActive(false);
    };
    setChatError("");
    voiceRecognition.current = recognition;
    setVoiceActive(true);
    try {
      recognition.start();
    } catch {
      voiceRecognition.current = null;
      setVoiceActive(false);
      setChatError("Voice input could not start. Please try again.");
    }
  };
  const send = async (
    question = draft,
    onlySources?: Source[],
    selected = context,
  ) => {
    if (!notebook || !question.trim() || abort.current) return;
    question = question.trim();
    if (
      !enabledSources.length &&
      !selected &&
      !visual &&
      !onlySources?.length
    ) {
      setChatError("Select at least one source in the sidebar first.");
      return;
    }
    setChatError("");
    if (selected && !onlySources) {
      await sendPassage(question, selected);
      return;
    }
    openConversation();
    const target = notebook.id;
    setMarginAnchor(
      selected
        ? {
            sourceId: selected.sourceId,
            page: selected.page,
            text: selected.quote,
          }
        : undefined,
    );
    if (selected?.anchorY !== undefined) trackPassage(selected.anchorY);
    else setMarginOffset(46);
    const selectedSources =
      onlySources ??
      (selected
        ? notebookSources.filter((s) => s.id === selected.sourceId)
        : enabledSources);
    const imageQuestion = onlySources ? undefined : visual;
    const { user, answer } = answerTurn(question, undefined, {
      showPages: wantsPages(question),
    });
    setDraft("");
    setSuggestionsOpen(false);
    setTab("chat");
    setPanelOpen(true);
    setContext(undefined);
    setVisual(undefined);
    setRetrievalInfo("");
    setChatError("");
    setNotebooks((list) =>
      list.map((n) =>
        n.id === target
          ? { ...n, messages: [...n.messages, user, { ...answer }] }
          : n,
      ),
    );
    await runAnswer(
      { kind: "notebook", notebookId: target },
      answer,
      async (signal, refresh) => {
        const requestedPage = !imageQuestion
          ? explicitPage(question, selectedSources)
          : undefined;
        if (requestedPage && pageOnlyRequest(question)) {
          answer.citations = [requestedPage];
          answer.showPages = true;
          answer.content = `${requestedPage.sourceName} · ${selectedSources.find((s) => s.id === requestedPage.sourceId)?.kind === "pptx" ? "Slide" : "Page"} ${requestedPage.page} [1]`;
          refresh();
        } else if (imageQuestion) {
          const result = await apiJSON<{ content: string; model?: string }>(
            "/api/vision",
            {
              image: imageQuestion.image,
              question,
              answerMode,
              systemPrompt: conversationPrompts[answerMode],
            },
            signal,
          );
          const imageSource = notebookSources.find(
            (s) => s.id === imageQuestion.sourceId,
          );
          answer.content = result.content + "\n\n[1]";
          if (result.model)
            setRetrievalInfo(`Image read with ${modelName(result.model)}`);
          answer.citations = [
            {
              id: 1,
              sourceId: imageQuestion.sourceId,
              sourceName: imageSource?.name ?? "Page image",
              page: imageQuestion.page,
              text: imageSource?.pages[imageQuestion.page - 1] || "",
            },
          ];
          refresh();
        } else {
          if (requestedPage) answer.showPages = true;
          await readAnswer(
            {
              question,
              answerMode,
              systemPrompt: conversationPrompts[answerMode],
              selection:
                selected && !requestedPage
                  ? {
                      sourceId: selected.sourceId,
                      page: selected.page,
                      quote: selected.quote.slice(0, 16000),
                    }
                  : undefined,
              history: chatHistory(generalConversationMessages),
              sources: selectedSources
                .filter(
                  (s) => !requestedPage || s.id === requestedPage.sourceId,
                )
                .map(({ id, name, pages }) => ({
                  id,
                  name,
                  // Empty other slots to preserve the original one-based page
                  // number while limiting numbered-page Q&A to its requested text.
                  pages: requestedPage
                    ? pages.map((text, index) =>
                        index === requestedPage.page - 1 ? text : "",
                      )
                    : pages,
                })),
            },
            signal,
            answer,
            refresh,
          );
        }
        answer.incomplete = false;
        // A source-grounded topic question becomes an independent note only
        // after the model has actually cited a source/page that exists. Keep the
        // same turn in the whole-notebook conversation as well.
        if (topicNoteNext && !selected && !onlySources && !imageQuestion) {
          const [anchor] = availableCitations(
            citedExcerpts(answer.content, answer.citations ?? []),
            selectedSources,
          );
          if (anchor) {
            const noteId = crypto.randomUUID();
            setNotebooks((list) =>
              list.map((current) => {
                if (current.id !== target) return current;
                const topicNote: PassageNote = {
                  id: noteId,
                  sourceId: anchor.sourceId,
                  page: anchor.page,
                  quote: anchor.text,
                  rects: [],
                  question,
                  answerMode,
                  model: status.model,
                  messages: [{ ...user, content: question }, { ...answer }],
                  createdAt: Date.now(),
                  topic: true,
                  active: true,
                  collapsed: false,
                };
                return {
                  ...current,
                  passageNotes: [
                    ...(current.passageNotes ?? []).map((note) => ({
                      ...note,
                      active: false,
                      collapsed: true,
                    })),
                    topicNote,
                  ],
                };
              }),
            );
            openSource(anchor.sourceId, anchor.page);
            setMarginAnchor({
              sourceId: anchor.sourceId,
              page: anchor.page,
              text: anchor.text,
            });
            setTopicNoteNext(false);
          }
        }
      },
    );
  };
  const renderReader = (kind: "primary" | "comparison") => {
    const pane =
      kind === "primary"
        ? {
            source,
            page,
            navigationKey,
            keyboardEnabled: !(mobile && panelOpen) && !sidebarOpen,
            setPage,
            evidence,
            onUndo: undoAnnotation,
            onRedo: redoAnnotation,
            canUndo: undoStack.current.length > 0,
            canRedo: redoStack.current.length > 0,
          }
        : {
            source: notebookSources.find((item) => item.id === compareId),
            page: comparePage,
            navigationKey: 0,
            setPage: setComparePage,
            keyboardEnabled: false,
          };
    const target = pane.source;
    return (
      <Reader
        {...pane}
        contentsHost={kind === "primary" ? contentsHost : null}
        summaryOptions={{
          configured: status.configured,
          auto: !!target && autoSummaries.current.has(target.id),
          onSaved: onSummariesSaved,
        }}
        onContentsSelect={revealReader}
        onOutline={kind === "primary" ? readingQuestions.onOutline : undefined}
        onFlashcard={(quote, number) => {
          if (target) void createFlashcard(target, quote, number);
        }}
        annotations={annotations}
        onAnnotate={addAnnotation}
        onAsk={(quote, page, question, anchorY, rects) => {
          if (!target) return;
          const selection = {
            quote,
            page,
            sourceId: target.id,
            anchorY,
            rects,
          };
          if (question) {
            void send(question, undefined, selection);
            return;
          }
          setContext(selection);
          setTab("chat");
          setPanelOpen(true);
          if (kind === "primary") setDraft("");
          requestAnimationFrame(() => composer.current?.focus());
        }}
        answerMode={answerMode}
        onAnswerMode={setAnswerMode}
        askingBusy={busy || creatingCard}
        passageAnchor={marginAnchor}
        passageNotes={notebook?.passageNotes}
        onOpenPassageNote={openPassageNote}
        onPassagePosition={trackPassage}
        onSelectAnnotation={selectAnnotation}
        onUpload={() => input.current?.click()}
        onUpdateSource={updateSource}
        onOCR={(number, image) => {
          if (target) void recognizePage(target, number, image);
        }}
        onVisual={(number, image) => {
          if (target) askImage(target, number, image);
        }}
      />
    );
  };
  const readNote = (note: SearchNote) => {
    setCompareId("");
    setReadingNoteId(note.id);
    revealReader();
  };
  const openNote = (note: SearchNote) => {
    if (note.kind === "passage") {
      openPassageNote(note.id);
      return;
    }
    setTab("notes");
    setPanelOpen(true);
    setNotesView(
      note.kind === "answer"
        ? "answers"
        : note.kind === "highlight"
          ? "highlights"
          : "scratchpad",
    );
    setAnnotationFilter("");
    setSearchNoteTarget(
      note.kind === "answer"
        ? `saved-answer-${note.id}`
        : note.kind === "highlight"
          ? `annotation-${note.id}`
          : "notebook-note",
    );
  };
  if (!ready) return <NotebookLoading />;
  return (
    <div
      className={`app ${sidebarOpen ? "sidebar-open" : ""} ${panelOpen ? "" : "panel-hidden"}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }
      }}
    >
      <input
        ref={backupInput}
        type="file"
        accept=".zip"
        className="sr-only"
        aria-label="Restore notebook backup"
        onChange={(e) => {
          if (e.target.files?.[0]) void restoreNotebook(e.target.files[0]);
        }}
      />
      <input
        ref={input}
        className="sr-only"
        type="file"
        accept=".pdf,.pptx"
        multiple
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
        }}
        aria-label="Upload sources"
      />
      {compactLayout && sidebarOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Dismiss sidebar"
          onClick={closeSidebar}
        />
      )}
      <aside
        className="sidebar"
        id="notebook-sidebar"
        aria-label="Notebook sidebar"
        hidden={!sidebarVisible}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeSidebar();
          }
        }}
      >
        <div className="sidebar-brand">
          <a
            className="brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setModal("library");
            }}
          >
            <Brand />
            <strong>
              Nemo<span>Doc</span>
            </strong>
          </a>
          <button
            className="icon-button"
            ref={sidebarCloser}
            aria-label="Close sidebar"
            title="Close sidebar"
            onClick={closeSidebar}
          >
            <PanelLeftClose size={18} />
          </button>
        </div>
        <div className="sidebar-scroll">
          <button className="nav-item" onClick={() => setModal("library")}>
            <Grid2X2 size={17} />
            All notebooks<span>{notebooks.length}</span>
          </button>
          <div className="sidebar-section-heading">
            <span>SOURCES</span>
            <span>{notebookSources.length}</span>
          </div>
          <button
            className="add-source"
            disabled={!!importing || !notebook}
            onClick={() => input.current?.click()}
          >
            {importing ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <Plus size={16} />
            )}
            Add source
          </button>
          {status.configured && (
            <p className="upload-disclosure">
              Your AI provider uses PDF text to summarize sections and suggest
              questions.
            </p>
          )}
          {notebookSources.length > 1 && (
            <label className="source-search">
              <Search size={14} />
              <input
                aria-label="Filter sources"
                placeholder="Find a source…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
          {notebookSources.length > 1 && (
            <label className="select-all">
              <input
                type="checkbox"
                checked={enabledSources.length === notebookSources.length}
                onChange={(e) =>
                  setEnabled((prev) => {
                    const next = new Set(prev);
                    notebookSources.forEach((s) => {
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                    });
                    return next;
                  })
                }
              />
              <span>Select all sources</span>
            </label>
          )}
          <div className="source-list">
            {notebookSources
              .filter(
                (s) =>
                  notebookSources.length < 2 ||
                  s.name.toLowerCase().includes(filter.toLowerCase()),
              )
              .map((s) => (
                <div
                  key={s.id}
                  className={`source-row ${!readingNote && sourceId === s.id ? "active" : ""}`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Use ${s.name} in chat`}
                    checked={enabled.has(s.id)}
                    onChange={(e) =>
                      setEnabled((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(s.id);
                        else next.delete(s.id);
                        return next;
                      })
                    }
                  />
                  <button
                    className="source-open"
                    onClick={() => openSource(s.id)}
                  >
                    <span className={`source-document-icon ${s.kind}`}>
                      <FileText size={17} />
                    </span>
                    <span>
                      <strong>{s.name.replace(/\.(pdf|pptx)$/i, "")}</strong>
                      <small>
                        {s.kind.toUpperCase()} · {s.pages.length}{" "}
                        {s.kind === "pptx" ? "slides" : "pages"}
                      </small>
                    </span>
                  </button>
                  <button
                    className="source-remove icon-button small"
                    aria-label={`Remove ${s.name}`}
                    title="Remove source"
                    onClick={() => void removeSource(s)}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
            {!notebookSources.length && (
              <div className="source-empty">
                <Layers size={25} strokeWidth={1.3} />
                <p>Your ideas start here.</p>
                <span>
                  Drop a PDF or slide deck
                  <br />
                  anywhere in this workspace.
                </span>
              </div>
            )}
          </div>
          <div ref={setContentsHost} />
          <div className="sidebar-section-heading">Notes</div>
          {notes.length ? (
            notes.map((note) => (
              <button
                key={note.id}
                className="contents-link"
                aria-current={readingNote === note ? "true" : undefined}
                title={note.title}
                onClick={() => readNote(note)}
              >
                <NotebookPen size={15} />
                <span>{note.title}</span>
              </button>
            ))
          ) : (
            <button
              className="contents-link"
              onClick={() => {
                setSidebarOpen(false);
                setTab("notes");
                setNotesView("scratchpad");
                setPanelOpen(true);
                requestAnimationFrame(() =>
                  document.getElementById("notebook-note")?.focus(),
                );
              }}
            >
              <NotebookPen size={15} />
              Write a note
            </button>
          )}
        </div>
        <div className="sidebar-bottom">
          <button
            aria-label="Help and shortcuts"
            onClick={() => setModal("help")}
          >
            <CircleHelp size={17} />
            Help & shortcuts
          </button>
        </div>
      </aside>
      <main className="workspace" inert={compactLayout && sidebarOpen}>
        <header className="workspace-header">
          <div className="breadcrumbs">
            <button
              className="icon-button sidebar-toggle"
              hidden={sidebarVisible && !compactLayout}
              ref={sidebarLauncher}
              aria-label={sidebarVisible ? "Hide sidebar" : "Open sidebar"}
              title={sidebarVisible ? "Hide sidebar" : "Open sidebar"}
              aria-expanded={sidebarVisible}
              aria-controls="notebook-sidebar"
              onClick={() => {
                if (sidebarVisible) closeSidebar();
                else if (compactLayout) setSidebarOpen(true);
                else setSidebarCollapsed(false);
              }}
            >
              {sidebarVisible ? (
                <PanelLeftClose size={19} />
              ) : (
                <PanelLeftOpen size={19} />
              )}
            </button>
            <span>My notebooks</span>
            <ChevronRight size={13} />
            <button
              className="notebook-title"
              title="All notebooks"
              onClick={() => setModal("library")}
            >
              <h1>{notebook?.title ?? "Welcome"}</h1>
            </button>
          </div>
          <WorkspaceSearch
            key={activeId}
            disabled={!notebook}
            sources={notebookSources}
            notes={notes}
            {...readingQuestions.search}
            questions={generalConversationMessages
              .filter((m) => m.role === "user")
              .map((m) => m.originalPrompt ?? m.content)}
            onSearch={setSearchNotebook}
            onAsk={(question) => {
              openConversation();
              if (question) setDraft(question);
              requestAnimationFrame(() => composer.current?.focus());
            }}
            onSource={openSource}
            onNote={readNote}
          />
          <WorkspaceTabs
            chatLauncher={chatLauncher}
            active={tab}
            open={panelOpen}
            onSelect={(value) => {
              if (value === "chat") {
                openConversation();
                return;
              }
              setTab(value);
              setPanelOpen(true);
            }}
          />
          <div className="header-actions">
            <button
              className="icon-button"
              aria-label={compareId ? "Close comparison" : "Compare sources"}
              title={compareId ? "Close comparison" : "Compare sources"}
              disabled={notebookSources.length < 2}
              onClick={() => {
                if (compareId) setCompareId("");
                else {
                  const second = notebookSources.find((s) => s.id !== sourceId);
                  if (second) {
                    setReadingNoteId(undefined);
                    setCompareId(second.id);
                    setComparePage(second.readingState?.page ?? 1);
                    setPanelOpen(false);
                  }
                }
              }}
            >
              <Layers size={16} />
            </button>
            <button
              className="icon-button"
              aria-label="New notebook"
              title="New notebook"
              disabled={busy}
              onClick={() => setModal("new")}
            >
              <Plus size={18} />
            </button>
            <NotebookActions
              disabled={!notebook}
              onExport={exportNotes}
              onBackup={() => void backupNotebook()}
              onRestore={() => backupInput.current?.click()}
            />
            <button
              className="subtle-button settings-launcher"
              aria-label="Settings"
              title="Settings"
              onClick={() => setModal("settings")}
            >
              <Settings2 size={16} />
              <span>Settings</span>
            </button>
          </div>
        </header>
        {saveError && (
          <div className="storage-error" role="alert">
            {saveError}
          </div>
        )}
        <div
          ref={readingArea}
          className={["work-area", compareId && "comparing"]
            .filter(Boolean)
            .join(" ")}
        >
          <div
            className="reading-workspace"
            inert={
              mobile &&
              panelOpen &&
              !(tab === "chat" && activePassageNote?.card?.x !== undefined)
            }
          >
            {compareId && (
              <div className="comparison-controls">
                <label>
                  Left
                  <select
                    aria-label="Left comparison source"
                    value={sourceId}
                    onChange={(e) => openSource(e.target.value)}
                  >
                    {notebookSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Right
                  <select
                    aria-label="Right comparison source"
                    value={compareId}
                    onChange={(e) => {
                      setCompareId(e.target.value);
                      setComparePage(1);
                    }}
                  >
                    {notebookSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary-button"
                  disabled={busy || sourceId === compareId}
                  onClick={() => {
                    const pair = notebookSources.filter(
                      (s) => s.id === sourceId || s.id === compareId,
                    );
                    setVisual(undefined);
                    setContext(undefined);
                    setTab("chat");
                    setPanelOpen(true);
                    void send(
                      "Compare these two sources. Explain agreements, differences, and complementary ideas, citing both sources.",
                      pair,
                    );
                  }}
                >
                  Compare ideas
                </button>
              </div>
            )}
            {ocrBusy && (
              <div className="ocr-progress" role="status">
                <LoaderCircle className="spin" size={14} />
                Recognizing page text…
                <button
                  aria-label="Cancel OCR"
                  onClick={() => featureAbort.current?.abort()}
                >
                  Cancel
                </button>
              </div>
            )}
            {ocrError && (
              <div className="form-error" role="alert">
                {ocrError}
                <button
                  className="icon-button small"
                  aria-label="Dismiss OCR error"
                  onClick={() => setOcrError("")}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {readingNote ? (
              <article className="note-reader" key={readingNote.id}>
                <div>
                  <button
                    className="subtle-button"
                    onClick={() => setReadingNoteId(undefined)}
                  >
                    <BookOpen size={16} />
                    Back to reader
                  </button>
                  <button
                    className="subtle-button"
                    onClick={() => openNote(readingNote)}
                  >
                    <NotebookPen size={16} />
                    {readingNote.kind === "passage"
                      ? "Open conversation"
                      : "Open in Notes"}
                  </button>
                </div>
                <h2>{readingNote.title}</h2>
                <MathMarkdown components={{ img: ({ alt }) => <>{alt}</> }}>
                  {readingNote.kind === "answer"
                    ? readingNote.text.slice(readingNote.title.length).trim()
                    : readingNote.text}
                </MathMarkdown>
              </article>
            ) : (
              <div className="readers-grid">
                {renderReader("primary")}
                {compareId && renderReader("comparison")}
              </div>
            )}
          </div>
          <AssistantPanel
            key={activeId}
            id="notebook-assistant"
            data-view={tab}
            data-context-answer={
              tab === "chat" && (activePassageNote || marginAnchor)
                ? "true"
                : undefined
            }
            offset={tab === "chat" ? marginOffset : 46}
            geometry={tab === "chat" ? activePassageNote?.card : undefined}
            geometryKey={activePassageNote?.id ?? `${activeId}:${tab}`}
            movable={tab === "chat" && Boolean(activePassageNote)}
            resizable={tab === "chat" && Boolean(activePassageNote)}
            expandable={tab === "agent" || tab === "graph"}
            onGeometryChange={(card) => {
              if (activePassageNote)
                setPassageNote(activeId, activePassageNote.id, (note) => ({
                  ...note,
                  card,
                }));
            }}
            onClose={() => {
              if (activePassageNote) {
                setPassageNote(activeId, activePassageNote.id, (note) => ({
                  ...note,
                  active: false,
                  collapsed: true,
                }));
                setMarginAnchor(undefined);
              }
              closeAssistant();
            }}
            title={
              tab === "chat" ? (
                activePassageNote ? (
                  `${passageAction(activePassageNote.question)} · ${source?.kind === "pptx" ? "Slide" : "Page"} ${activePassageNote.page}`
                ) : marginAnchor ? (
                  `Ask · ${notebookSources.find((s) => s.id === marginAnchor.sourceId)?.kind === "pptx" ? "Slide" : "Page"} ${marginAnchor.page}`
                ) : (
                  <>
                    <MessageSquare size={17} />
                    Conversation
                  </>
                )
              ) : tab === "notes" ? (
                "Notes"
              ) : tab === "studio" ? (
                "Studio"
              ) : tab === "graph" ? (
                "Graph"
              ) : (
                "Agent"
              )
            }
            aria-label="Notebook assistant"
            onKeyDown={(event) => {
              if (event.key === "Escape" && !modal && !suggestionsOpen) {
                event.stopPropagation();
                closeAssistant();
              }
            }}
          >
            {tab === "graph" && notebook ? (
              <NotebookGraph
                key={activeId}
                notebookId={activeId}
                title={notebook.title}
                sources={notebookSources}
                notes={notes}
                artifacts={artifacts}
                onCitation={showCitation}
                onSource={(id) => openSource(id)}
                onStudy={(id) => {
                  setFocusedArtifactId(id);
                  setTab("studio");
                }}
                onNote={openNote}
              />
            ) : tab === "agent" ? (
              <AgentPanel
                key={activeId}
                notebookId={activeId}
                notebookTitle={notebook?.title || "Notebook"}
                sources={notebookSources}
                notes={
                  notebook &&
                  (notebook.notes.trim() ||
                    notebook.passageNotes?.length ||
                    notebook.messages.some((m) => m.savedToNotes) ||
                    notebookAnnotations.length)
                    ? exportNotebookNotes(
                        notebook,
                        notebookAnnotations,
                        notebookSources,
                      )
                    : ""
                }
                onCitation={showCitation}
                onSave={saveArtifact}
                onSaveResearch={saveResearch}
                savedResearchRuns={notebook?.savedResearchRuns ?? []}
                onSettings={() => setModal("settings")}
              />
            ) : tab === "studio" ? (
              <StudyStudio
                focusId={focusedArtifactId}
                attempts={notebook?.quizAttempts ?? []}
                onAttempt={(attempt) =>
                  setNotebooks((list) =>
                    list.map((current) => {
                      if (
                        current.id !== attempt.notebookId ||
                        current.quizAttempts?.some((a) => a.id === attempt.id)
                      )
                        return current;
                      const updated = {
                        ...current,
                        quizAttempts: [
                          ...(current.quizAttempts ?? []),
                          attempt,
                        ],
                      };
                      void storage.notebook(updated).catch(reportStorageError);
                      return updated;
                    }),
                  )
                }
                onClearProgress={() =>
                  setNotebooks((list) =>
                    list.map((current) => {
                      if (current.id !== activeId) return current;
                      const updated = { ...current, quizAttempts: [] };
                      void storage.notebook(updated).catch(reportStorageError);
                      return updated;
                    }),
                  )
                }
                notebookId={activeId}
                sources={enabledSources}
                availableSources={notebookSources}
                artifacts={artifacts}
                onSave={saveArtifact}
                onDelete={deleteArtifact}
                onCitation={showCitation}
              />
            ) : tab === "chat" ? (
              <>
                <div className="chat-scroll">
                  {!panelMessages.length ? (
                    <div className="chat-welcome">
                      <h2>Ask a question</h2>
                      {enabledSources.length ? (
                        <>
                          <p>
                            Explore{" "}
                            {enabledSources.length === 1
                              ? enabledSources[0].name
                              : `your ${enabledSources.length} selected sources`}{" "}
                            with answers linked to the original pages.
                          </p>
                          {preparingQuestions ? (
                            <p role="status">{generatingMessage}</p>
                          ) : (
                            (
                              questionPrompts?.slice(0, 2) ?? [
                                [
                                  "Summarize the key ideas",
                                  "Summarize the key ideas in my sources.",
                                ],
                                [
                                  "Quiz me on this material",
                                  "Create five study questions with short answers based on my sources.",
                                ],
                              ]
                            ).map(([label, prompt]) => (
                              <button
                                key={label}
                                disabled={busy}
                                onClick={() => chooseSuggestion(prompt)}
                              >
                                {label}
                                <ArrowRight size={15} />
                              </button>
                            ))
                          )}
                        </>
                      ) : (
                        <p>
                          {notebookSources.length
                            ? "Select a source in the sidebar to ask a question."
                            : "Add a PDF or slide deck to start a conversation."}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="messages" aria-live="polite">
                      {panelMessages.map((m) => {
                        const currentCitations = availableCitations(
                          m.citations ?? [],
                          notebookSources,
                          activeId,
                        );
                        const cited = citedExcerpts(
                          m.content,
                          m.citations ?? [],
                        );
                        const citedIds = new Set(cited.map(({ id }) => id));
                        const displayedCitations = currentCitations.filter(
                          ({ id }) => citedIds.has(id),
                        );
                        const passageNote = notebook?.passageNotes?.find(
                          (note) =>
                            note.messages.some(
                              (message) => message.id === m.id,
                            ),
                        );
                        const passageSource = passageNote
                          ? notebookSources.find(
                              (item) => item.id === passageNote.sourceId,
                            )
                          : undefined;
                        return (
                          <div
                            key={m.id}
                            id={`chat-message-${m.id}`}
                            className={`message ${m.role}`}
                          >
                            {m.role === "user" && passageNote && (
                              <button
                                type="button"
                                className="message-passage-context"
                                title="Show this passage in the document"
                                onClick={() => openPassageNote(passageNote.id)}
                              >
                                <span className="message-passage-label">
                                  <FileText size={13} />
                                  Cited a passage
                                </span>
                                <span className="message-passage-quote">
                                  {passageNote.quote}
                                </span>
                                <span className="message-passage-source">
                                  {passageSource?.name.replace(
                                    /\.(pdf|pptx)$/i,
                                    "",
                                  ) ?? "Source"}
                                  <span aria-hidden="true">·</span>
                                  {passageSource?.kind === "pptx"
                                    ? "Slide"
                                    : "Page"}{" "}
                                  {passageNote.page}
                                </span>
                              </button>
                            )}
                            {m.role === "assistant" && (
                              <div className="message-author">
                                <Brand small />
                                <strong>NemoDoc</strong>
                              </div>
                            )}
                            {m.role === "user" ? (
                              <p className="message-question">
                                {
                                  (m.originalPrompt ?? m.content).split(
                                    "\n\nSelected passage from ",
                                  )[0]
                                }
                              </p>
                            ) : m.content ? (
                              <AnswerEditor
                                savedNotes={notebook?.notes}
                                message={m}
                                onSave={(text) => editAnswer(m.id, text)}
                              >
                                <MathMarkdown
                                  components={{
                                    a: ({ href, children }) => {
                                      if (href?.startsWith("#citation-")) {
                                        const citation = currentCitations.find(
                                          (c) =>
                                            c.id === Number(href.slice(10)),
                                        );
                                        return citation ? (
                                          <button
                                            className="inline-citation"
                                            onClick={() =>
                                              showCitation(citation)
                                            }
                                          >
                                            {children}
                                          </button>
                                        ) : (
                                          <span>
                                            {children} (source unavailable)
                                          </span>
                                        );
                                      }
                                      return (
                                        <a
                                          href={href}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          {children}
                                        </a>
                                      );
                                    },
                                  }}
                                >
                                  {citationMarkdown(
                                    m.content,
                                    currentCitations,
                                  )}
                                </MathMarkdown>
                              </AnswerEditor>
                            ) : m.error ? (
                              <div className="form-error" role="alert">
                                {m.error}
                              </div>
                            ) : m.cancelled ? (
                              <div className="form-error" role="status">
                                Answer cancelled. You can regenerate it.
                              </div>
                            ) : (
                              <div className="thinking">
                                <span />
                                <span />
                                <span />
                                <small>Reading your sources</small>
                              </div>
                            )}
                            {m.role === "assistant" &&
                              cited.some(
                                (c) =>
                                  !displayedCitations.some(
                                    (valid) => valid.id === c.id,
                                  ),
                              ) && (
                                <p
                                  className="citation-unavailable"
                                  role="status"
                                >
                                  Some cited source pages are unavailable. Your
                                  answer is preserved.
                                </p>
                              )}
                            {m.role === "assistant" &&
                              m.content &&
                              !!m.citations?.length && (
                                <div className="citation-list">
                                  {displayedCitations.map((c) => (
                                    <button
                                      key={c.id}
                                      title={c.text}
                                      onClick={() => showCitation(c)}
                                    >
                                      <span>{c.id}</span>
                                      {c.sourceName
                                        .replace(/\.(pdf|pptx)$/i, "")
                                        .slice(0, 23)}
                                      <small>
                                        {notebookSources.find(
                                          (s) => s.id === c.sourceId,
                                        )?.kind === "pptx"
                                          ? "Slide"
                                          : "Page"}{" "}
                                        {c.page}
                                      </small>
                                    </button>
                                  ))}
                                </div>
                              )}
                            {m.role === "assistant" && m.content && (
                              <SupportingPages
                                message={m}
                                sources={notebookSources}
                                open={showCitation}
                              />
                            )}
                            {m.role === "assistant" &&
                              passageNote &&
                              m.content.trim() &&
                              !m.incomplete &&
                              m.id !== streamingMessageId && (
                                <div
                                  className="passage-message-actions"
                                  aria-label="Passage answer actions"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(
                                        m.content,
                                      );
                                      notify("Answer copied");
                                    }}
                                  >
                                    <Copy size={14} />
                                    <span>Copy</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      regeneratePassage(passageNote.id, m.id)
                                    }
                                  >
                                    <RefreshCw size={14} />
                                    <span>Regenerate</span>
                                  </button>
                                  {isCompletedAssistantAnswer(m) && (
                                    <button
                                      type="button"
                                      className="save-answer"
                                      disabled={m.savedToNotes}
                                      onClick={() => saveAnswer(m.id)}
                                    >
                                      <Check size={14} />
                                      <span>
                                        {m.savedToNotes
                                          ? "Saved"
                                          : "Add to Notes"}
                                      </span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      deletePassageNote(passageNote.id)
                                    }
                                  >
                                    <Trash2 size={14} />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              )}
                            {isCompletedAssistantAnswer(m) &&
                              !passageNote &&
                              m.id !== streamingMessageId && (
                                <button
                                  type="button"
                                  className="save-answer"
                                  disabled={m.savedToNotes}
                                  onClick={() => saveAnswer(m.id)}
                                >
                                  <Check size={14} />
                                  {m.savedToNotes ? "Saved" : "Save to Notes"}
                                </button>
                              )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div ref={chatBottom} />
                </div>
              </>
            ) : (
              <div className="notes-scroll">
                <div className="notes-intro">
                  <div
                    className="notes-view-switch"
                    role="group"
                    aria-label="Notes sections"
                  >
                    <button
                      type="button"
                      aria-pressed={notesView === "answers"}
                      onClick={() => setNotesView("answers")}
                    >
                      Answers <span>{savedAnswers.length}</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={notesView === "highlights"}
                      onClick={() => setNotesView("highlights")}
                    >
                      Highlights <span>{notebookAnnotations.length}</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={notesView === "scratchpad"}
                      onClick={() => setNotesView("scratchpad")}
                    >
                      Notebook
                    </button>
                  </div>
                </div>
                {notesView === "answers" ? (
                  <section className="notes-section" aria-label="Saved answers">
                    <div className="notes-section-heading">
                      <strong>Saved answers</strong>
                      <span>Oldest first</span>
                    </div>
                    {savedAnswers.length ? (
                      <div className="saved-answer-list">
                        {savedAnswers.map(({ answer, question }, index) => (
                          <SavedAnswerCard
                            key={answer.id}
                            number={index + 1}
                            notesText={notebook?.notes ?? ""}
                            onEdit={(text) => editAnswer(answer.id, text)}
                            question={question}
                            answer={answer}
                            sources={notebookSources}
                            passage={notebook?.passageNotes?.find((note) =>
                              note.messages.some(
                                (message) => message.id === answer.id,
                              ),
                            )}
                            onCitation={showCitation}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="notes-empty">
                        <MessageSquare size={25} strokeWidth={1.5} />
                        <p>No saved answers.</p>
                        <button
                          type="button"
                          className="notes-open-chat"
                          onClick={openConversation}
                        >
                          Open conversation <ArrowRight size={14} />
                        </button>
                      </div>
                    )}
                  </section>
                ) : notesView === "highlights" ? (
                  <section
                    className="notes-section"
                    aria-label="Highlights and annotations"
                  >
                    <div className="notes-section-heading">
                      <strong>Highlights & annotations</strong>
                      <span>{notebookAnnotations.length} saved</span>
                    </div>
                    <input
                      className="annotation-filter"
                      aria-label="Filter annotations"
                      placeholder="Filter highlights…"
                      value={annotationFilter}
                      onChange={(e) => setAnnotationFilter(e.target.value)}
                    />
                    {filteredAnnotations.map((a, index) => (
                      <div
                        key={a.id}
                        id={`annotation-${a.id}`}
                        className={`annotation-card ${a.color} ${a.id === selectedAnnotation ? "focused" : ""}`}
                      >
                        <div>
                          <button
                            className="annotation-source"
                            onClick={() => openSource(a.sourceId, a.page)}
                          >
                            <FileText size={12} />
                            {sources
                              .find((s) => s.id === a.sourceId)
                              ?.name.replace(/\.(pdf|pptx)$/i, "")
                              .slice(0, 26)}
                            <span>
                              {sources.find((s) => s.id === a.sourceId)
                                ?.kind === "pptx"
                                ? "slide"
                                : "page"}{" "}
                              {a.page}
                            </span>
                          </button>
                          <span className="annotation-sequence">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <button
                            className="icon-button small"
                            aria-label="Delete annotation"
                            onClick={() => void removeAnnotation(a)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        <blockquote>{a.quote}</blockquote>
                        <textarea
                          aria-label="Annotation note"
                          placeholder="Add your thought…"
                          value={a.note}
                          autoFocus={activeAnnotation?.id === a.id}
                          onFocus={() => setSelectedAnnotation(a.id)}
                          onChange={(e) =>
                            editAnnotation({ ...a, note: e.target.value })
                          }
                        />
                        <div className="annotation-colors">
                          <input
                            className="annotation-tags"
                            aria-label="Annotation tags"
                            placeholder="Add tags…"
                            value={(a.tags ?? []).join(", ")}
                            onChange={(e) =>
                              editAnnotation({
                                ...a,
                                tags: e.target.value
                                  .split(",")
                                  .map((t) => t.trimStart()),
                              })
                            }
                          />
                          {(["yellow", "mint", "lavender"] as const).map(
                            (c) => (
                              <button
                                key={c}
                                aria-label={`Change annotation to ${c}`}
                                className={`color-dot ${c} ${a.color === c ? "chosen" : ""}`}
                                onClick={() =>
                                  editAnnotation({ ...a, color: c })
                                }
                              />
                            ),
                          )}
                        </div>
                      </div>
                    ))}
                    {!filteredAnnotations.length && (
                      <div className="notes-empty">
                        <NotebookPen size={25} strokeWidth={1.4} />
                        <p>
                          {annotationFilter
                            ? "No highlights match this filter."
                            : "Highlights from your reading will appear here."}
                        </p>
                        <span>
                          {annotationFilter
                            ? "Try another word or clear the filter."
                            : "Select a passage in the reader and choose Highlight or Note."}
                        </span>
                      </div>
                    )}
                  </section>
                ) : (
                  <section
                    className="notes-section"
                    aria-label="Notebook notes"
                  >
                    <div className="notes-section-heading">
                      <strong>Notebook notes</strong>
                      <span>Auto-saved</span>
                    </div>
                    <div className="notebook-note">
                      <label htmlFor="notebook-note">
                        <NotebookPen size={15} />
                        Ideas, connections, and reminders
                        <span>
                          <Check size={12} /> Saved locally
                        </span>
                      </label>
                      <textarea
                        id="notebook-note"
                        aria-label="Notebook notes"
                        placeholder="Write a note…"
                        value={notebook?.notes ?? ""}
                        onChange={(e) => {
                          if (notebook)
                            updateNotebook({
                              ...notebook,
                              notes: e.target.value,
                              notesUpdatedAt: Date.now(),
                            });
                        }}
                      />
                    </div>
                  </section>
                )}
              </div>
            )}
          </AssistantPanel>
          <div
            ref={chatDock}
            className="workspace-chat chat-composer-area"
            aria-label="Notebook chat"
            hidden={!panelOpen || tab === "agent"}
          >
            {suggestionsOpen && (
              <section
                id="chat-suggestions"
                className="chat-suggestions"
                aria-label="Suggested questions"
              >
                <header>
                  <div>
                    <strong>Suggested questions</strong>
                  </div>
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label="Close suggestions"
                    onClick={() => setSuggestionsOpen(false)}
                  >
                    <X size={16} />
                  </button>
                </header>
                {preparingQuestions ? (
                  <p role="status">{generatingMessage}</p>
                ) : (
                  <div className="prompt-cards">
                    {(
                      questionPrompts ?? [
                        [
                          "Summarize sources",
                          "Summarize the key ideas in my sources.",
                        ],
                        [
                          "Compare ideas",
                          "What connections can you find between the ideas in my sources?",
                        ],
                        [
                          "Practice questions",
                          "Create five study questions with short answers based on my sources.",
                        ],
                      ]
                    ).map(([label, prompt]) => (
                      <button
                        key={label}
                        onClick={() => chooseSuggestion(prompt)}
                        disabled={busy || !enabledSources.length}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}
            {retrievalInfo && (
              <small className="retrieval-info" role="status">
                {retrievalInfo}
              </small>
            )}
            {visual && (
              <div className="visual-context">
                <img
                  src={visual.image}
                  alt="Selected page for visual question"
                />
                <span>Page {visual.page} · ask about this image</span>
                <button
                  className="icon-button small"
                  aria-label="Remove page image"
                  onClick={() => setVisual(undefined)}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {chatError && (
              <div className="chat-error" role="alert">
                {chatError}
                <button
                  aria-label="Dismiss chat error"
                  className="icon-button small"
                  onClick={() => setChatError("")}
                >
                  <X size={13} />
                </button>
              </div>
            )}
            {context && (
              <div className="quote-context">
                <div>
                  <span>Selected passage · p. {context.page}</span>
                  <p>{context.quote}</p>
                </div>
                <button
                  className="icon-button small"
                  aria-label="Clear selected passage"
                  onClick={() => setContext(undefined)}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <ConversationComposer
              {...{
                answerMode,
                status,
                composer,
                draft,
                busy,
                activePassageNote,
                openConversation,
                setDraft,
                notebookSources,
                topicNoteNext,
                setTopicNoteNext,
                suggestionsOpen,
                setSuggestionsOpen,
                voiceActive,
                voiceInputAvailable,
                toggleVoiceInput,
                setAnswerMode,
                context,
                enabledSources,
              }}
              send={async () => {
                await send();
              }}
              onStop={() => abort.current?.abort()}
            />
          </div>
        </div>
      </main>
      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          <span>{toast.message}</span>
          {toast.undo && <button onClick={toast.undo}>Undo</button>}
          <button
            className="icon-button small"
            aria-label="Dismiss notification"
            onClick={() => setToast(undefined)}
          >
            <X size={13} />
          </button>
        </div>
      )}
      {importing && (
        <div className="import-progress" role="status">
          <LoaderCircle className="spin" size={17} />
          <span>{importing}</span>
        </div>
      )}
      {noteCitation && (
        <Modal
          title={`Notebook notes · section ${noteCitation.page}`}
          onClose={() => setNoteCitation(undefined)}
        >
          <p className="modal-description">
            Approved note snapshot used when this material was created.
          </p>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {noteCitation.text}
          </p>
        </Modal>
      )}
      {modal === "new" && (
        <Modal title="New notebook" onClose={() => setModal(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void createNotebook();
            }}
          >
            <label className="form-label">
              Notebook title
              <input
                autoFocus
                data-modal-autofocus
                placeholder="Notebook title"
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            <label className="form-label">
              Description <span>optional</span>
              <input
                placeholder="Description (optional)"
                maxLength={160}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <button
              className="primary-button modal-submit"
              disabled={!title.trim()}
            >
              <Plus size={16} />
              Create notebook
            </button>
          </form>
        </Modal>
      )}
      {modal === "library" && (
        <Modal title="Your notebooks" onClose={() => setModal(null)}>
          <NotebookLibrary
            notebooks={notebooks}
            sources={sources}
            activeId={activeId}
            busy={busy}
            onOpen={openNotebook}
            onCreate={() => setModal("new")}
          />
        </Modal>
      )}
      {modal === "settings" && (
        <Modal title="Settings" onClose={() => setModal(null)}>
          <nav className="settings-sections" aria-label="Settings sections">
            {(
              [
                ["general", "General"],
                ["search", "Search"],
                ["mcp", "MCP servers"],
                ["conversation", "Conversation"],
              ] as const
            ).map(([section, label]) => (
              <button
                type="button"
                key={section}
                aria-pressed={settingsSection === section}
                onClick={() => setSettingsSection(section)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div hidden={settingsSection !== "general"}>
            <AppearanceSettings theme={theme} onChange={setTheme} />
            <ConnectionSettings
              onSaved={() => {
                void apiJSON<AIStatus>("/api/status")
                  .then(setStatus)
                  .catch(() => {});
              }}
            />
          </div>
          <div hidden={settingsSection !== "search"}>
            <WebResearchConnection />
          </div>
          {settingsSection === "mcp" && <McpConnections overview />}
          <div hidden={settingsSection !== "conversation"}>
            <ConversationPromptSettings
              prompts={conversationPrompts}
              onChange={updateConversationPrompts}
              saveError={conversationPromptSaveError}
            />
          </div>
        </Modal>
      )}
      {searchNotebook !== undefined && (
        <NotebookSearch
          initialQuery={searchNotebook}
          sources={enabledSources}
          notes={notes}
          onCitation={showCitation}
          onNote={openNote}
          onClose={() => setSearchNotebook(undefined)}
        />
      )}
      {modal === "help" && (
        <Modal title="A few things to know" onClose={() => setModal(null)}>
          <div className="help-list">
            <div>
              <Upload size={20} />
              <p>
                <strong>Bring your sources</strong>Drop a PDF or .pptx anywhere.
                Up to 50 MB and 500 pages per source. Export complex slide decks
                to PDF for the best fidelity.
              </p>
            </div>
            <div>
              <NotebookPen size={20} />
              <p>
                <strong>Read actively</strong>Select text to highlight,
                annotate, or ask AI. Use the area highlight tool for images and
                scanned pages.
              </p>
            </div>
            <div>
              <BookOpen size={20} />
              <p>
                <strong>Find your rhythm</strong>Choose vertical, horizontal, or
                book view. Use ← and → to turn pages. Enter sends a question;
                Shift + Enter adds a line.
              </p>
            </div>
            <div>
              <FolderOpen size={20} />
              <p>
                <strong>Keep what matters</strong>Your library persists in this
                browser. Download originals and export notes before clearing
                site data. Use notebook backups to retain documents, notes,
                conversations, and study materials. Legacy .ppt files need
                conversion to PDF or .pptx.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
