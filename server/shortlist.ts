import { z } from "zod";
import type { AgentCitation, AgentRun, AgentTask } from "../src/agent-types.ts";
import type {
  ResearchSourceActivity,
  ShortlistCandidate,
  ShortlistField,
  ShortlistObservation,
  VerifiedShortlist,
} from "../src/shortlist-types.ts";
import { comparisonColumn as comparableField } from "../src/shortlist-types.ts";
import type { McpEvidenceItem } from "../src/mcp-types.ts";

const label = z.string().trim().min(1).max(120);
const shortfallReason = z
  .string()
  .trim()
  .max(1600)
  .optional()
  .describe(
    "Only when fewer candidates qualify, briefly explain the missing evidence. Omit for a full shortlist.",
  );
const benchmark = z
  .object({ name: label, language: label, split: label, metric: label })
  .strict();
const observation = z
  .object({
    value: z.string().trim().min(1).max(400),
    citationId: z.number().int().positive(),
    excerpt: z.string().trim().min(1).max(1200),
  })
  .strict();
export const shortlistInput = z
  .object({
    shortfallReason,
    candidates: z
      .array(
        z
          .object({
            name: label,
            identityCitationId: z.number().int().positive(),
            fields: z
              .array(
                z
                  .object({
                    key: label,
                    observations: z.array(observation).max(4),
                    benchmark: benchmark.optional(),
                  })
                  .strict(),
              )
              .min(1)
              .max(24),
          })
          .strict(),
      )
      .max(12),
  })
  .strict();

// Some function-calling providers serialize array arguments twice. Decode only
// complete JSON arrays in declared array positions, then enforce the same schema.
export function parseShortlistInput(raw: unknown) {
  function array(value: unknown): unknown {
    if (typeof value !== "string" || !value.trimStart().startsWith("["))
      return value;
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : value;
    } catch {
      return value;
    }
  }
  if (raw && typeof raw === "object" && "candidates" in raw) {
    const rows = array(raw.candidates);
    raw = {
      ...raw,
      candidates: Array.isArray(rows)
        ? rows.map((candidate) => {
            if (!candidate || typeof candidate !== "object") return candidate;
            const fields = array(candidate.fields);
            return {
              ...candidate,
              fields: Array.isArray(fields)
                ? fields.map((f) =>
                    f && typeof f === "object"
                      ? { ...f, observations: array(f.observations) }
                      : f,
                  )
                : fields,
            };
          })
        : rows,
    };
  }
  return shortlistInput.parse(raw);
}

export const modelComparisonInput = z
  .object({ modelIds: z.string().trim().min(1).max(2400), shortfallReason })
  .strict();

/** Prefer explicit task scope. Infer only simple requests with a count next to
 * a candidate noun, avoiding unrelated counts such as the number of papers to read. */
export function requestedShortlistSize(
  task: Pick<AgentTask, "shortlistSize" | "prompt">,
) {
  if (task.shortlistSize !== undefined) return task.shortlistSize;
  const words =
    "one two three four five six seven eight nine ten eleven twelve".split(" ");
  const count = "(\\d{1,2}|" + words.join("|") + ")";
  const noun =
    "(?:models?|candidates?|vendors?|suppliers?|products?|options?|tools?|providers?|companies|brands?|offers?|papers?|studies|datasets?)";
  const adjectives = "(?:[a-z-]+\\s+){0,3}";
  const phrase = count + "\\s+" + adjectives + noun + "\\b";
  const explicit = new RegExp(
    "\\b(?:find|compare|identify|rank|select|choose|return|shortlist|discover)\\s+(?:the\\s+)?(?:top\\s+|best\\s+)?" +
      phrase,
    "i",
  );
  const chosen =
    explicit.exec(task.prompt) ??
    new RegExp("\\b" + count + "\\s+" + noun + "\\b", "i").exec(task.prompt);
  if (!chosen) return;
  const size = Number(chosen[1]) || words.indexOf(chosen[1].toLowerCase()) + 1;
  return size >= 1 && size <= 12 ? size : undefined;
}
export function openedModelCards(citations: AgentCitation[]) {
  const cards = new Map<string, AgentCitation>();
  for (const c of citations) {
    if (
      c.serverId === "huggingface" &&
      c.entityId?.startsWith("hf:") &&
      c.evidenceLevel === "full-text" &&
      c.revision &&
      !cards.has(c.entityId.slice(3))
    )
      cards.set(c.entityId.slice(3), c);
  }
  return cards;
}
export function selectModelCards(modelIds: string, citations: AgentCitation[]) {
  const cards = openedModelCards(citations);
  const ids = [
    ...new Set(
      modelIds
        .split(/[,;\n]/)
        .map((s) => s.trim().replace(/^hf:/, ""))
        .filter(Boolean),
    ),
  ];
  if (!ids.length || ids.length > 12)
    throw Error(
      "Choose between one and twelve exact opened Hub model IDs, separated by commas.",
    );
  return ids.map((id) => {
    const card = cards.get(id);
    if (!card)
      throw Error(
        "Each chosen model needs an opened revision-pinned card. Available model IDs: " +
          [...cards.keys()].join(", "),
      );
    return card;
  });
}
function sameRevision(card: AgentCitation, citations: AgentCitation[]) {
  return citations.filter(
    (c) =>
      c.serverId === "huggingface" &&
      c.entityId === card.entityId &&
      c.revision === card.revision,
  );
}

function modelMention(repo: string, citations: AgentCitation[]) {
  const slug = repo.split("/")[1];
  const sharedName = citations.some(
    (c) =>
      c.entityId?.startsWith("hf:") &&
      c.entityId !== "hf:" + repo &&
      c.entityId.split("/")[1]?.toLowerCase() === slug.toLowerCase(),
  );
  const id = "(?<![a-z0-9_.-])" + escapeLiteral(repo);
  const bare = sharedName ? "" : "|(?<![a-z0-9_./-])" + escapeLiteral(slug);
  return new RegExp("(?:" + id + bare + ")(?![a-z0-9_.-])", "i");
}
export function cardPaperIds(card: AgentCitation, citations: AgentCitation[]) {
  const ids = new Set<string>();
  for (const c of sameRevision(card, citations)) {
    for (const id of c.hubMetadata?.paperIds ?? [])
      if (/^(?:\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})(?:v\d+)?$/i.test(id))
        ids.add(id);
    for (const match of c.text.matchAll(
      /(?:arxiv\s*:\s*|https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/)((?:\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})(?:v\d+)?)/gi,
    ))
      ids.add(match[1]);
  }
  return [...ids];
}

const languageNames = new Intl.DisplayNames(["en"], {
  type: "language",
  fallback: "none",
});
const languageCodes =
  "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split(
    " ",
  );
export function requestedLanguageTags(request: string) {
  return languageCodes.filter((code) => {
    const name = languageNames.of(code);
    return name && containsValue(request, name);
  });
}

/** Build common model-comparison cells directly from the pinned Hub record.
 * A paper referenced by a card is bibliographic evidence, never a score. */
export function modelComparison(
  cards: AgentCitation[],
  run: AgentRun,
  languages: string[] = [],
): ShortlistCandidate[] {
  return cards.map((card) => {
    const name = card.entityId!.slice(3),
      records = sameRevision(card, run.citations);
    const fields: ShortlistField[] = [];
    const field = (
      key: string,
      observations: ShortlistObservation[],
      allowMultiple = false,
    ) => {
      const values = new Set(observations.map((o) => normalize(o.value)));
      fields.push({
        key,
        observations,
        status: !values.size
          ? "missing"
          : !allowMultiple && values.size > 1
            ? "conflicting"
            : "verified",
      });
    };
    const metadataValues = (
      prefix: string,
      valueOf: (
        m: NonNullable<McpEvidenceItem["hubMetadata"]>,
      ) => string | undefined,
    ) =>
      records.flatMap((c) => {
        if (c.evidenceLevel !== "metadata" || !c.hubMetadata) return [];
        const value = valueOf(c.hubMetadata);
        const line = prefix + value;
        return value && c.text.split("\n").includes(line)
          ? [capture(c, value, line, run.startedAt)]
          : [];
      });
    const licenses = metadataValues("cardData.license: ", (m) =>
      m.license?.join(", "),
    );
    for (const c of records.filter(
      (c) => c.evidenceLevel === "full-text" && c.text.startsWith("---"),
    )) {
      const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(c.text)?.[1];
      const match = header?.match(
        /^license:[ \t]*['"]?([a-z0-9][a-z0-9.+_-]*)['"]?[ \t]*\r?$/im,
      );
      if (
        match &&
        !licenses.some((o) => normalize(o.value) === normalize(match[1]))
      )
        licenses.push(capture(c, match[1].trim(), match[0], run.startedAt));
    }
    field("License", licenses);
    field(
      "Size (parameter count)",
      metadataValues("safetensors.total: ", (m) =>
        m.parameterCount !== undefined
          ? m.parameterCount + " parameters"
          : undefined,
      ),
    );
    field(
      "Languages",
      metadataValues("cardData.language: ", (m) => m.languages?.join(", ")),
    );
    const references = cardPaperIds(card, run.citations);
    const papers = run.citations.filter(
      (p) =>
        p.serverId === "arxiv" &&
        p.entityId?.startsWith("arxiv:") &&
        references.some((ref) =>
          /v\d+$/.test(ref)
            ? p.revision === ref
            : p.entityId === "arxiv:" + ref,
        ),
    );
    field(
      "Papers referenced by model card",
      papers.map((p) =>
        capture(p, p.sourceName, p.text.slice(0, 1000), run.startedAt),
      ),
      true,
    );
    const matches: ShortlistObservation[] = [];
    const mention = modelMention(name, run.citations);
    for (const c of run.citations.filter((c) => c.kind === "web")) {
      const index = c.text.search(mention);
      if (index < 0 && hubRepository(c.url) !== name) continue;
      const start = Math.max(0, index - 140);
      matches.push(
        capture(
          c,
          c.sourceName,
          c.text.slice(start, start + 550),
          run.startedAt,
        ),
      );
    }
    field("Public pages mentioning this model", matches, true);
    const scores = new Map<string, ShortlistField>();
    const external = new Map<string, ShortlistObservation[]>();
    for (const c of records)
      for (const row of c.hubMetadata?.benchmarkResults ?? []) {
        if (c.evidenceLevel !== "metadata") continue;
        const benchmark = {
          name: row.benchmark,
          language: row.language,
          split: row.split,
          metric: row.metric,
        };
        const line = c.text
          .split("\n")
          .find(
            (s) =>
              s ===
              `model-index: ${row.benchmark} · language: ${row.language} · split: ${row.split} · ${row.metric}: ${row.value}`,
          );
        if (!line) continue;
        const key = comparableField({ key: "Benchmark score", benchmark });
        const f: ShortlistField = scores.get(key) ?? {
          key: "Publisher-reported benchmark score",
          benchmark,
          observations: [],
          status: "verified",
        };
        const value = String(row.value);
        if (f.observations.some((o) => o.value !== value))
          f.status = "conflicting";
        f.observations.push({
          ...capture(c, value, line, run.startedAt),
          benchmark,
        });
        scores.set(key, f);
        const metricValue = new RegExp(
          escapeLiteral(row.metric) +
            "\\s*[:=]\\s*" +
            escapeLiteral(value) +
            "(?![\\d.%])",
          "i",
        );
        for (const source of run.citations.filter(
          (s) => s.kind === "web" && s.url && !hubRepository(s.url),
        )) {
          const rowText = source.text
            .split(/\r?\n/)
            .find(
              (row) =>
                row.length <= 1200 &&
                mention.test(row) &&
                metricValue.test(row) &&
                [...Object.values(benchmark), value].every((v) =>
                  containsValue(row, v),
                ),
            );
          if (!rowText) continue;
          const findings = external.get(row.language) ?? [];
          findings.push({
            ...capture(source, value, rowText, run.startedAt),
            benchmark,
          });
          external.set(row.language, findings);
        }
      }
    fields.push(...scores.values());
    if (!scores.size && !languages.length)
      field("Publisher-reported benchmark score", []);
    for (const code of new Set([...languages, ...external.keys()])) {
      const name = languageCodes.includes(code) ? languageNames.of(code) : code;
      if (
        !Array.from(scores.values()).some(
          (f) => f.benchmark?.language.toLowerCase() === code,
        )
      )
        field(`Publisher-reported benchmark score (${name})`, []);
      field(
        `External benchmark verification (${name})`,
        external.get(code) ?? [],
        true,
      );
    }
    if (!languages.length && !external.size)
      field("External benchmark verification", []);
    return {
      id: card.entityId!,
      name,
      identity: capture(card, name, card.text.slice(0, 1200), run.startedAt),
      fields,
    };
  });
}

const normalize = (text: string) =>
  text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const escapeLiteral = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function hubRepository(url?: string) {
  const link = url ? URL.parse(url) : null;
  if (!link || link.hostname !== "huggingface.co") return;
  const [owner, repo, section] = link.pathname.split("/").filter(Boolean);
  if (
    [
      "spaces",
      "datasets",
      "docs",
      "blog",
      "papers",
      "collections",
      "api",
      "learn",
      "organizations",
    ].includes(owner)
  )
    return;
  if (
    !owner ||
    !repo ||
    (section && !["blob", "raw", "tree", "resolve"].includes(section))
  )
    return;
  if ([owner, repo].every((segment) => /^[\w.-]+$/.test(segment)))
    return owner + "/" + repo;
}
function containsValue(excerpt: string, value: string) {
  const needle = normalize(value);
  const haystack = normalize(excerpt);
  const literal = escapeLiteral(needle);
  // Include signs, decimals and units when checking numbers; language codes and
  // short identifiers must also match complete tokens (e.g. "de" vs "model").
  if (/^[+−-]?\d+(?:[.,]\d+)?%?$/.test(needle))
    return new RegExp(
      `(?<![\\p{L}\\d.,+−-])${literal}(?![\\p{L}\\d%]|[.,]\\d)`,
      "u",
    ).test(haystack);
  const left = /^[\p{L}\p{N}]/u.test(needle) ? "(?<![\\p{L}\\p{N}])" : "";
  const right = /[\p{L}\p{N}]$/u.test(needle) ? "(?![\\p{L}\\p{N}])" : "";
  return new RegExp(left + literal + right, "u").test(haystack);
}

function capture(
  citation: AgentCitation,
  value: string,
  excerpt: string,
  observedAt: number,
): ShortlistObservation {
  return {
    value,
    citationId: citation.id,
    excerpt,
    sourceUri:
      citation.sourceUri ??
      citation.url ??
      `nemodoc:source/${encodeURIComponent(citation.sourceId)}?page=${citation.page}`,
    sourceName: citation.sourceName,
    retrievedAt: citation.retrievedAt ?? observedAt,
    revision: citation.revision,
    evidenceLevel: citation.evidenceLevel ?? "full-text",
  };
}

export function verifyShortlist(
  input: z.infer<typeof shortlistInput>,
  run: AgentRun,
): ShortlistCandidate[] {
  const byId = new Map(run.citations.map((c) => [c.id, c]));
  const seen = new Set<string>();
  return input.candidates.map((candidate) => {
    const identity = byId.get(candidate.identityCitationId);
    if (!identity)
      throw new Error(
        "Candidate identity requires an original record opened in this run.",
      );
    if (
      identity.kind === "web" &&
      hubRepository(identity.url) &&
      run.toolAccess?.mcpSources?.some(
        (grant) =>
          grant.serverId === "huggingface" &&
          grant.toolNames.includes("read_model_card"),
      )
    )
      throw new Error(
        "Use the revision-pinned read_model_card citation for the identity of a Hub model, instead of a web preview.",
      );
    if (
      identity.entityId?.startsWith("hf:") &&
      (!identity.revision || identity.evidenceLevel !== "full-text")
    )
      throw new Error(
        "Open the revision-pinned model card before adding a Hub candidate.",
      );
    const id =
      identity.entityId ??
      identity.sourceUri ??
      identity.url ??
      identity.sourceId;
    if (seen.has(id))
      throw new Error("A shortlist cannot contain the same candidate twice.");
    if (
      ![id, identity.sourceName, identity.text].some((s) =>
        normalize(s).includes(normalize(candidate.name)),
      )
    )
      throw new Error("Use a candidate name from its original record.");
    seen.add(id);
    const fieldKeys = new Set<string>();
    const fields = candidate.fields.map((field) => {
      if (
        /benchmark|score/i.test(field.key) &&
        !field.benchmark &&
        field.observations.length
      )
        throw new Error(
          "Report a benchmark score only with its benchmark, language, split and metric. Use a missing field if the evidence is incomplete.",
        );
      const key = comparableField(field);
      if (fieldKeys.has(key))
        throw new Error(
          "Combine observations for each field and benchmark context.",
        );
      fieldKeys.add(key);
      const observations = field.observations.map((entry) => {
        const citation = byId.get(entry.citationId);
        if (
          !citation ||
          !normalize(citation.text).includes(normalize(entry.excerpt))
        )
          throw new Error(
            "Each field needs an excerpt from the original record identified by its citation.",
          );
        if (citation.entityId?.startsWith("hf:") && citation.entityId !== id)
          throw new Error("A field cannot cite another model's card.");
        if (id.startsWith("hf:") && citation.entityId !== id) {
          const mention = modelMention(id.slice(3), run.citations);
          const linkedPaper =
            !field.benchmark &&
            /paper|publication|reference/i.test(field.key) &&
            citation.serverId === "arxiv" &&
            cardPaperIds(identity, run.citations).some(
              (ref) =>
                citation.revision === ref ||
                citation.entityId === "arxiv:" + ref,
            );
          if (!mention.test(entry.excerpt) && !linkedPaper)
            throw Error(
              "An external excerpt must explicitly identify the candidate model. Bibliographic fields may also cite a paper explicitly linked by the pinned card.",
            );
        }
        if (!containsValue(entry.excerpt, entry.value))
          throw new Error(
            "Transcribe the field value from the cited excerpt, or leave the field missing.",
          );
        if (
          field.benchmark &&
          !Object.values(field.benchmark).every((term) =>
            containsValue(entry.excerpt, term),
          )
        )
          throw new Error(
            "The cited benchmark record must identify all four comparison dimensions.",
          );
        return {
          ...capture(citation, entry.value, entry.excerpt, run.startedAt),
          benchmark: field.benchmark,
        };
      });
      const unique = new Set(observations.map((o) => normalize(o.value)));
      const status: ShortlistField["status"] = !unique.size
        ? "missing"
        : unique.size > 1
          ? "conflicting"
          : "verified";
      return {
        key: field.key,
        benchmark: field.benchmark,
        observations,
        status,
      };
    });
    return {
      id,
      name: candidate.name,
      fields,
      identity: capture(
        identity,
        candidate.name,
        identity.text.slice(0, 1200),
        run.startedAt,
      ),
    };
  });
}

export function compareShortlist(
  candidates: ShortlistCandidate[],
  previous?: AgentTask["shortlistBaseline"],
  refreshedOutsideSelection: ShortlistCandidate[] = [],
): VerifiedShortlist {
  if (!previous) return { candidates };
  const changes: NonNullable<VerifiedShortlist["changes"]> = {
    previousRunId: previous.runId,
    previousCandidates: structuredClone(previous.candidates),
    added: [],
    changed: [],
    unverified: [],
  };
  if (refreshedOutsideSelection.length)
    changes.refreshedOutsideSelection = refreshedOutsideSelection;
  const current = new Map(
    [...refreshedOutsideSelection, ...candidates].map((item) => [
      item.id,
      item,
    ]),
  );
  const old = new Set(previous.candidates.map((item) => item.id));
  changes.added = candidates
    .filter((item) => !old.has(item.id))
    .map((item) => item.id);
  for (const baseline of previous.candidates) {
    const latest = current.get(baseline.id);
    if (!latest) {
      changes.unverified.push(baseline.id);
      continue;
    }
    const before = new Map(baseline.fields.map((f) => [comparableField(f), f]));
    const after = new Map(latest.fields.map((f) => [comparableField(f), f]));
    const changed = new Set<string>();
    let unverified = false;
    if (
      baseline.identity.revision &&
      latest.identity.revision &&
      baseline.identity.revision !== latest.identity.revision
    )
      changed.add("Revision");
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(key),
        b = after.get(key);
      if (!b?.observations.length) {
        if (a?.observations.length) unverified = true;
        continue;
      }
      const values = (f?: ShortlistField) =>
        JSON.stringify(
          [...new Set(f?.observations.map((o) => normalize(o.value)))].sort(),
        );
      if (values(a) !== values(b)) changed.add(b.key);
    }
    if (changed.size)
      changes.changed.push({ id: baseline.id, fields: [...changed] });
    if (unverified) changes.unverified.push(baseline.id);
  }
  return { candidates, changes };
}

/** Advance the successfully read parts of a watch even when a different source
 * is down. Historical observations keep their original citation and timestamp. */
export function advanceShortlistBaseline(
  runId: string,
  shortlist: VerifiedShortlist,
  previous: AgentTask["shortlistBaseline"],
  degraded: boolean,
): AgentTask["shortlistBaseline"] {
  if (!shortlist.candidates.length && degraded) return previous;
  const current = structuredClone(shortlist.candidates);
  if (!degraded || !previous) return { runId, candidates: current };
  const byId = new Map(current.map((candidate) => [candidate.id, candidate]));
  const refreshedOutside = new Set(
    shortlist.changes?.refreshedOutsideSelection?.map((c) => c.id),
  );
  for (const old of previous.candidates) {
    const candidate = byId.get(old.id);
    if (!candidate) {
      if (refreshedOutside.has(old.id)) continue;
      current.push(structuredClone(old));
      continue;
    }
    const fields = new Map(
      candidate.fields.map((field) => [comparableField(field), field]),
    );
    for (const field of old.fields) {
      const key = comparableField(field);
      if (!fields.get(key)?.observations.length && field.observations.length)
        fields.set(key, structuredClone(field));
    }
    candidate.fields = [...fields.values()];
  }
  return { runId, candidates: current };
}

export function shortlistReport(
  shortlist: VerifiedShortlist,
  sources: ResearchSourceActivity[],
) {
  const lines = shortlist.candidates.length
    ? []
    : ["No candidates could be verified in this observation."];
  if (shortlist.selectionNote) lines.push(shortlist.selectionNote, "");
  for (const candidate of shortlist.candidates) {
    lines.push(`### ${candidate.name} [${candidate.identity.citationId}]`);
    for (const field of candidate.fields) {
      const benchmark = field.benchmark;
      const scope = benchmark
        ? ` (${benchmark.name}, ${benchmark.language}, ${benchmark.split}, ${benchmark.metric})`
        : "";
      const values = field.observations
        .map((item) => `${item.value} [${item.citationId}]`)
        .join(" / ");
      lines.push(
        `- ${field.key}${scope}: ${values || "Missing evidence"}${field.status === "conflicting" ? " (conflicting sources)" : ""}`,
      );
    }
    lines.push("");
  }
  for (const source of sources.filter((s) => s.failures))
    lines.push(`Could not verify all records from ${source.serverName}.`);
  if (shortlist.changes?.unverified.length)
    lines.push(
      "Some prior observations could not be verified again. Their earlier evidence is retained.",
    );
  return lines.join("\n").trim();
}
