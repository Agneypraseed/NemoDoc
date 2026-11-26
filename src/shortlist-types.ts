export interface BenchmarkContext {
  name: string;
  language: string;
  split: string;
  metric: string;
}

export interface ShortlistObservation {
  value: string;
  citationId: number;
  sourceUri: string;
  sourceName: string;
  excerpt: string;
  retrievedAt: number;
  revision?: string;
  evidenceLevel: "metadata" | "abstract" | "full-text";
  benchmark?: BenchmarkContext;
}

export interface ShortlistField {
  key: string;
  status: "verified" | "missing" | "conflicting";
  observations: ShortlistObservation[];
  benchmark?: BenchmarkContext;
}

/** Scores share a comparison column only within the same evaluation context. */
export function comparisonColumn(
  field: Pick<ShortlistField, "key" | "benchmark">,
) {
  const b = field.benchmark;
  const parts = b
    ? ["benchmarkScore", b.name, b.language, b.split, b.metric]
    : [field.key];
  return JSON.stringify(
    parts.map((s) =>
      s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase(),
    ),
  );
}

export interface ShortlistCandidate {
  id: string;
  name: string;
  identity: ShortlistObservation;
  fields: ShortlistField[];
}

export interface VerifiedShortlist {
  candidates: ShortlistCandidate[];
  requestedSize?: number;
  selectionNote?: string;
  changes?: {
    previousRunId: string;
    added: string[];
    changed: { id: string; fields: string[] }[];
    unverified: string[];
    previousCandidates: ShortlistCandidate[];
    refreshedOutsideSelection?: ShortlistCandidate[];
  };
}

export interface ResearchSourceActivity {
  serverId: string;
  serverName: string;
  calls: number;
  candidates: number;
  failures: number;
}
