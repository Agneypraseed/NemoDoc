import type { AgentCitation, AgentRun } from "../src/agent-types.ts";
import type {
  ShortlistCandidate,
  ShortlistObservation,
} from "../src/shortlist-types.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import test from "node:test";
import assert from "node:assert/strict";
import type { Notebook, Source } from "../src/types.ts";
import type { WorkflowRun } from "../src/workspace-types.ts";
import {
  researchReportMarkdown,
  researchReportDocument,
  agentReportMarkdown,
  saveResearchToNotes,
} from "../src/lib/research-report.ts";
import { createBackup, readBackup } from "../src/lib/backup.ts";
import { citationIssues } from "../src/lib/citations.ts";

const notebook: Notebook = {
  id: "book",
  title: "Research notebook",
  description: "",
  createdAt: 1,
  notes: "Existing edited notes.",
  messages: [
    {
      id: "stream",
      role: "assistant",
      content: "Partial answer",
      incomplete: true,
    },
  ],
};
const source: Source = {
  id: "mml",
  notebookId: "book",
  name: "Book.pdf",
  kind: "pdf",
  pages: ["Actual page one", "Page two"],
  blob: new Blob(["fixture"], { type: "application/pdf" }),
  createdAt: 1,
  size: 7,
};
const run: WorkflowRun = {
  id: "run-1",
  notebookId: "book",
  workflow: "research_team",
  prompt: "Explain PCA and its limits",
  sourceIds: ["mml"],
  noteIds: [],
  includeProgress: false,
  status: "completed",
  snapshotRevision: "fixture",
  connection: {
    mode: "notebook",
    model: "nemotron",
    baseUrl: "https://example.test/v1",
    configurationRevision: "fixture",
  },
  createdAt: 1,
  calls: 4,
  steps: [],
  evidence: [],
  answer:
    "Original passage [1]. Web finding [3]. Unknown [99]. Wrong page [2, p. 1].",
  citations: [
    {
      id: 1,
      sourceId: "mml",
      sourceName: "Book.pdf",
      page: 1,
      text: "Actual page one",
    },
    {
      id: 2,
      sourceId: "mml",
      sourceName: "Book.pdf",
      page: 2,
      text: "Uncited page two",
    },
  ],
  webEvidence: [
    {
      id: 3,
      url: "https://example.com/research",
      title: "Extracted source",
      text: "Extracted original content",
      retrievedAt: 1,
    },
  ],
  researchTeam: [
    {
      id: "agent",
      name: "Researcher",
      focus: "Read original",
      status: "completed",
      stage: "completed",
      assignedModel: "nemotron-model",
      answer: "Original [1].",
      citationIds: [1],
    },
  ],
};

test("citation diagnostics identify wrong pages and unknown/web references without correcting them", () => {
  const evidence = [{ id: 1, page: 88 }, { id: 4, page: 350 }, { id: 5 }];
  assert.deepEqual(
    citationIssues(
      "Wrong [1, p.350]. Correct [4, p.350]. Web [5, p.1]. Unknown [99].",
      evidence,
    ),
    [
      "Citation [1] is PDF page 88, not page 350.",
      "Citation [5] is web evidence and cannot have a PDF page qualifier.",
      "Citation [99] was not retrieved.",
    ],
  );
});

test("save research appends question, report and cited evidence while preserving existing notes and streaming metadata", () => {
  const saved = saveResearchToNotes(notebook, run, [source])!;
  assert.ok(saved.notes.startsWith(notebook.notes));
  assert.match(saved.notes, /Explain PCA/);
  assert.match(saved.notes, /Actual page one/);
  assert.match(saved.notes, /Extracted original content/);
  assert.match(saved.notes, /retrieved/);
  assert.ok(!saved.notes.includes("Uncited page two"));
  assert.deepEqual(saved.messages, notebook.messages);
  assert.deepEqual(saved.savedResearchRuns, ["run-1"]);
  assert.equal(saveResearchToNotes(saved, run, [source]), undefined);
  assert.equal(
    saveResearchToNotes(notebook, { ...run, notebookId: "another" }, [source]),
    undefined,
  );
  assert.equal(
    saveResearchToNotes(notebook, { ...run, status: "running" }, [source]),
    undefined,
  );
  assert.equal(
    saveResearchToNotes(notebook, { ...run, answer: "" }, [source]),
    undefined,
  );
  assert.ok(
    !saveResearchToNotes(notebook, run, [])!.notes.includes("Actual page one"),
  );
});

test("failed report exports preserve completed findings without presenting a successful synthesis", () => {
  const markdown = researchReportMarkdown(
    {
      ...run,
      status: "failed",
      error: "Reviewer unavailable",
      answer: "Unfinished synthesis",
    },
    true,
  );
  assert.match(markdown, /Partial findings/);
  assert.match(markdown, /Reviewer unavailable/);
  assert.match(markdown, /Original \[1\]/);
  assert.ok(!markdown.includes("Unfinished synthesis"));
});

test("research save state and notes survive ZIP backup and older notebooks remain compatible", async () => {
  const saved = saveResearchToNotes(notebook, run, [source])!;
  const restored = await readBackup(
    await createBackup({
      notebooks: [saved],
      sources: [source],
      annotations: [],
      artifacts: [],
    }),
  );
  assert.equal(restored.notebooks[0].notes, saved.notes);
  assert.deepEqual(restored.notebooks[0].savedResearchRuns, [run.id]);
  assert.equal(
    saveResearchToNotes(restored.notebooks[0], run, restored.sources),
    undefined,
  );
  const old = await readBackup(
    await createBackup({
      notebooks: [notebook],
      sources: [source],
      annotations: [],
      artifacts: [],
    }),
  );
  assert.equal(old.notebooks[0].savedResearchRuns, undefined);
});

test("automatic research saves cited notebook and web findings without losing edits or duplicating reports", () => {
  const automatic = {
    id: "automatic-1",
    notebookId: notebook.id,
    status: "completed",
    answer: "Notebook finding [1]. Public finding [2]. Removed document [3].",
    sent: { prompt: "Compare definitions" },
    connection: { model: "nvidia/test-nemotron" },
    citations: [
      {
        id: 1,
        sourceId: source.id,
        sourceName: source.name,
        page: 1,
        text: "Cited page",
      },
      {
        id: 2,
        sourceId: "web",
        sourceName: "Primary paper",
        kind: "web",
        url: "https://example.org/paper",
        page: 1,
        text: "Cited web passage",
      },
      {
        id: 3,
        sourceId: "removed",
        sourceName: "Removed.pdf",
        page: 1,
        text: "Removed passage",
      },
      {
        id: 4,
        sourceId: source.id,
        sourceName: source.name,
        page: 2,
        text: "Uncited passage",
      },
    ],
  } as unknown as AgentRun;
  const saved = saveResearchToNotes(notebook, automatic, [source])!;
  assert.ok(saved.notes.startsWith(notebook.notes));
  assert.match(saved.notes, /Cited page/);
  assert.match(saved.notes, /https:\/\/example.org\/paper/);
  assert.ok(!saved.notes.includes("Removed passage"));
  assert.ok(!saved.notes.includes("Uncited passage"));
  assert.deepEqual(saved.messages, notebook.messages);
  assert.equal(saveResearchToNotes(saved, automatic, [source]), undefined);
});

function personalRun(
  id: string,
  citations: AgentCitation[],
  override: Partial<AgentRun> = {},
): AgentRun {
  return {
    id,
    taskId: "watch",
    notebookId: notebook.id,
    title: "Watch report",
    status: "completed",
    startedAt: 1000,
    connection: { baseUrl: "https://example.test", model: "test" },
    sent: {
      prompt: "Review the evidence",
      sourceIds: [],
      skill: "research",
      memoryIds: [],
    },
    steps: [],
    materials: [],
    citations,
    answer: "The original source was reviewed [1].",
    calls: 1,
    ...override,
  };
}
function observation(
  c: AgentCitation,
  excerpt: string,
  value: string,
): ShortlistObservation {
  return {
    value,
    citationId: c.id,
    sourceUri: c.sourceUri!,
    sourceName: c.sourceName,
    excerpt,
    retrievedAt: c.retrievedAt!,
    revision: c.revision,
    evidenceLevel: "full-text",
  };
}
function row(item: ShortlistObservation): ShortlistCandidate {
  return {
    id: "hf:org/model",
    name: "org/model",
    identity: item,
    fields: [{ key: "License", status: "verified", observations: [item] }],
  };
}
test("a saved or downloaded comparison includes the complete cited chunks, current specialist evidence and prior receipts despite reused IDs", () => {
  const sectionUri = "https://example.org/model/card";
  const original: AgentCitation = {
    id: 1,
    sourceId: "record-1",
    sourceName: "Model card",
    sourceUri: sectionUri,
    serverId: "huggingface",
    kind: "mcp",
    entityId: "hf:org/model",
    page: 1,
    revision: "old",
    retrievedAt: 75,
    evidenceLevel: "full-text",
    text:
      "Original header\nlicense: MIT\n" +
      "Earlier full passage. ".repeat(150) +
      "OLD RECORD TAIL",
  };
  const updated = {
    ...original,
    text:
      "New header\nlicense: Apache-2.0\n" +
      "Current full passage. ".repeat(150) +
      "NEW RECORD TAIL",
    revision: "new",
    retrievedAt: 100,
  };
  const more: AgentCitation = {
    id: 2,
    kind: "web",
    page: 1,
    sourceId: "web2",
    sourceName: "Remote publication",
    url: "https://example.com/publication",
    text: "Specialist statement.\nEnd of specialist web excerpt.",
    retrievedAt: 18,
  };
  const separate = {
    ...updated,
    id: 3,
    text: "Second chunk of the same original record.\nDistinct last line.",
  };
  const leadOnly = { ...updated, id: 4, text: "Uncited retrieval candidate." };
  const oldRun = personalRun("original-watch", [original], { startedAt: 75 });
  const falseRun = personalRun(
    "foreign",
    [{ ...original, text: original.text + " OUTSIDE NOTEBOOK" }],
    { notebookId: "different", startedAt: 75 },
  );
  const later = personalRun("current", [updated, more, separate, leadOnly], {
    answer: "The watch has been refreshed.",
    agents: [
      {
        id: "a",
        name: "Reviewer",
        assignment: "Verify the web record",
        instructions: "",
        status: "completed",
        model: "test",
        kind: "web_researcher",
        startedAt: 4,
        answer: "The publication reports this [2].",
        calls: 1,
        citationIds: [2, 4],
      },
    ],
    shortlist: {
      candidates: [
        row(observation(updated, "license: Apache-2.0", "Apache-2.0")),
      ],
      changes: {
        previousRunId: "prior-baseline",
        added: [],
        changed: [{ id: "hf:org/model", fields: ["License"] }],
        unverified: [],
        previousCandidates: [row(observation(original, "license: MIT", "MIT"))],
        refreshedOutsideSelection: [
          row(observation(separate, "Second chunk", "Separate observation")),
        ],
      },
    },
  });
  const history = [falseRun, oldRun];
  const doc = researchReportDocument(later, { sources: [source], history });
  assert.equal(
    researchReportMarkdown(later, { sources: [source], history }),
    doc.markdown,
  );
  assert.equal(
    agentReportMarkdown(later, { sources: [source], history }),
    doc.markdown,
  );
  assert.equal(
    saveResearchToNotes(notebook, later, [source], history)!.notes,
    notebook.notes + "\n\n" + doc.markdown + "\n",
  );
  assert.equal(doc.evidence.length, 4);
  assert.deepEqual(
    doc.evidence
      .filter((s) => s.citationId === 1)
      .map((s) => s.runId)
      .sort(),
    ["current", "original-watch"],
  );
  for (const content of [
    "NEW RECORD TAIL",
    "OLD RECORD TAIL",
    "End of specialist web excerpt.",
    "Distinct last line.",
  ])
    assert.ok(doc.markdown.includes(content));
  assert.doesNotMatch(
    doc.markdown,
    /OUTSIDE NOTEBOOK|Uncited retrieval candidate/,
  );
  assert.match(doc.markdown, /prior-baseline/);
  assert.match(doc.markdown, /1970-01-01T00:00:00\.075Z/);
  assert.ok(doc.narrative.includes("The publication reports this [2]."));
  assert.ok(!doc.narrative.includes("Review the evidence"));
  assert.equal(doc.markdown.split("NEW RECORD TAIL").length, 2);
  const noHistory = researchReportDocument(later, { history: [falseRun] });
  assert.ok(
    noHistory.evidence.some(
      (s) =>
        s.runId === "prior-baseline" && s.markdown.includes("license: MIT"),
    ),
  );
  assert.ok(!noHistory.markdown.includes("OLD RECORD TAIL"));
});
test("completed workflow and both destinations retain specialist-only evidence, notes and distinct chunks, and exclude removed sources", () => {
  const citations: AgentCitation[] = [
    { ...run.citations[0], text: "First chunk" },
    { ...run.citations[0], id: 2, text: "Second chunk of same page" },
    {
      ...run.citations[0],
      id: 4,
      sourceId: "notes:book",
      sourceName: "Notes",
      text: "Authorized notes snapshot",
    },
    {
      ...run.citations[0],
      id: 5,
      sourceId: "notes:elsewhere",
      text: "Outside notes",
    },
    { ...run.citations[0], id: 6, sourceId: "removed", text: "Removed page" },
  ];
  const study: WorkflowRun = {
    ...run,
    citations,
    answer: "The first chunk [1].",
    researchTeam: [
      {
        ...run.researchTeam![0],
        answer: "Further source work [2,3,4,5,6].",
        citationIds: [2, 3, 4, 5, 6],
      },
    ],
  };
  const doc = researchReportDocument(study, { sources: [source] });
  assert.equal(
    saveResearchToNotes(notebook, study, [source])!.notes,
    notebook.notes + "\n\n" + doc.markdown + "\n",
  );
  assert.deepEqual(doc.evidence.map((c) => c.citationId).sort(), [1, 2, 3, 4]);
  assert.match(doc.markdown, /Second chunk of same page/);
  assert.match(doc.markdown, /Authorized notes snapshot/);
  assert.match(doc.markdown, /Notebook notes snapshot · Chunk 1/);
  assert.match(doc.markdown, /Notebook snapshot/);
  assert.doesNotMatch(doc.markdown, /Outside notes|Removed page/);
});
test("downloaded Markdown keeps untrusted source text verbatim inside a literal block and only creates a safe provenance link", () => {
  const payload = [
    "<img src='https://example.invalid/passive'>",
    "![embedded](https://example.invalid/remote-image)",
    "````",
    "\n### Cited evidence",
    "[fake]: https://example.invalid/forged",
    "TAIL",
  ].join("\n");
  const c: AgentCitation = {
    id: 1,
    sourceId: "mcp1",
    kind: "mcp",
    page: 1,
    sourceName: "Primary ![embed](https://example.invalid/heading)",
    serverId: "example",
    sourceUri: "catalog:paper/1",
    url: "https://example.org/original",
    text: payload,
    revision: "v1",
    retrievedAt: 0,
    evidenceLevel: "abstract",
  };
  const result = researchReportDocument(
    personalRun("secure", [c], {
      answer:
        "Primary evidence [1]. ![remote](https://example.invalid/beacon) <img src='x'>. [unsafe](javascript:void(0))",
    }),
  );
  assert.ok(result.evidence[0].markdown.includes(payload));
  assert.equal(result.evidence.length, 1);
  const html = renderToStaticMarkup(
    createElement(ReactMarkdown, {
      remarkPlugins: [remarkGfm],
      children: result.markdown,
    }),
  );
  assert.doesNotMatch(
    html,
    /<img\b|href="(?:javascript:|catalog:)|<h3>Cited evidence<.h3>[\s\S]*<h3>Cited evidence/,
  );
  assert.match(html, /<a href="https:\/\/example\.org\/original"/);
  assert.match(html, /1970-01-01T00:00:00\.000Z/);
  assert.match(html, /TAIL/);
});
test("ordinary authored prose, public links and chunk filenames remain intact in the portable Markdown", () => {
  const answer =
    "Read the [original paper](https://example.org/paper) about vision & language. Its value is x < y [1].";
  const doc = researchReportDocument({
    ...run,
    answer,
    citations: [{ ...run.citations[0], sourceName: "Book_v2.pdf" }],
  });
  assert.ok(doc.narrative.includes(answer));
  assert.ok(doc.markdown.includes("[1] Book_v2.pdf"));
});
test("a historical report removes provider planning before citation selection, preserving fenced examples and the exact cited passage", () => {
  const example = "```xml\n</think>\n[2]\n```";
  const answer =
    "Original finding [1].\n\n" +
    example +
    "\n\nThe literal `<analysis>` appears in the example.";
  const saved = {
    ...run,
    answer: "Planning-only source [2].\n</think>\n" + answer,
    citations: [
      {
        ...run.citations[0],
        text: "Verbatim source:\n</think>\n```xml\n<analysis>example</analysis>\n```",
      },
      run.citations[1],
    ],
    researchTeam: [
      {
        ...run.researchTeam![0],
        answer: "Specialist draft [2].\n</think>\nIndependent finding [1].",
        citationIds: [1, 2],
      },
    ],
  };
  const doc = researchReportDocument(saved);
  assert.doesNotMatch(
    doc.markdown,
    /Planning-only|Specialist draft|Uncited page two/,
  );
  assert.deepEqual(
    doc.evidence.map((e) => e.citationId),
    [1],
  );
  assert.ok(doc.narrative.includes(answer));
  assert.ok(doc.narrative.includes("Independent finding [1]."));
  assert.ok(doc.evidence[0].markdown.includes(saved.citations[0].text));
});
