// Pure helpers for hybrid (vector + lexical) report search and unit normalization.

// Cosine distance threshold for pure vector hits (lexical matches always pass). Keeps unrelated
// passages out of the context when a query asks about something the reports don't cover.
export const MAX_VECTOR_DISTANCE = 0.62;
const RRF_K = 60;

const STOP_WORDS = new Set([
  "about",
  "after",
  "been",
  "between",
  "does",
  "done",
  "each",
  "from",
  "funding",
  "have",
  "into",
  "many",
  "money",
  "more",
  "most",
  "much",
  "over",
  "paid",
  "report",
  "reports",
  "since",
  "spent",
  "texas",
  "that",
  "their",
  "them",
  "they",
  "this",
  "through",
  "total",
  "tpwf",
  "tpwd",
  "were",
  "what",
  "when",
  "where",
  "which",
  "with",
  "year",
  "years",
]);

/** Distinctive terms for lexical matching alongside dense vector search (proper nouns first). */
export function lexicalTerms(query?: string, place?: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const push = (term: string) => {
    const clean = term.trim();
    const key = clean.toLowerCase();
    if (clean.length < 4 || STOP_WORDS.has(key) || seen.has(key)) return;
    seen.add(key);
    ordered.push(clean);
  };
  if (place) push(place);
  const raw = query ?? "";
  for (const m of raw.match(/\b[A-Z][a-zA-Z0-9-]+(?:\s+[A-Z][a-zA-Z0-9-]+)?\b/g) ?? []) push(m);
  for (const m of raw.match(/[a-zA-Z0-9-]+/g) ?? []) push(m);
  return ordered.slice(0, 4);
}

const USD_ALIASES = new Set(["$", "usd", "dollar", "dollars", "money"]);

/** Normalizes unit inputs so "dollars" or "acre" doesn't silently miss "USD" or "acres". */
export function unitVariants(unit?: string): string[] | null {
  if (!unit?.trim()) return null;
  const norm = unit.trim().toLowerCase();
  if (USD_ALIASES.has(norm)) return ["usd"];
  const stem = norm.endsWith("s") && norm.length > 3 ? norm.slice(0, -1) : norm;
  return [...new Set([norm, stem, `${stem}s`])];
}

/** Reciprocal Rank Fusion over vector + lexical hits, dropping far-away non-lexical vector hits. */
export function mergeHybrid<T extends { id: string; distance?: number }>(
  vectorRows: T[],
  lexicalRows: T[],
  limit: number,
  maxDistance = MAX_VECTOR_DISTANCE,
): T[] {
  const lexicalIds = new Set(lexicalRows.map((r) => r.id));
  const scores = new Map<string, number>();
  const byId = new Map<string, T>();

  vectorRows.forEach((row, i) => {
    if ((row.distance ?? 0) > maxDistance && !lexicalIds.has(row.id)) return;
    byId.set(row.id, row);
    scores.set(row.id, (scores.get(row.id) ?? 0) + 1 / (RRF_K + i + 1));
  });
  lexicalRows.forEach((row, i) => {
    if (!byId.has(row.id)) byId.set(row.id, row);
    scores.set(row.id, (scores.get(row.id) ?? 0) + 1 / (RRF_K + i + 1));
  });

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => byId.get(id))
    .filter((r): r is T => r !== undefined);
}

export type FigureRow = {
  id: string;
  report_year: number;
  page: number;
  value: string;
  unit: string;
  kind: string;
  at_least: boolean;
  cumulative: boolean;
  period_from: number | null;
  period_to: number | null;
  description: string;
  project: string | null;
  places: string;
  quote: string;
  regions: string | null;
  programs: string | null;
  funds: string | null;
  funds_note: string | null;
  distance?: number;
};

export type SimilarRow = {
  id: string;
  report_year: number;
  page: number;
  value: string;
  quote: string;
};

const FUNDS_LABEL: Record<string, string> = {
  tpwf: "TPWF money",
  others: "NOT TPWF money",
  combined: "COMBINED TPWF+others money (TPWF share unstated)",
};

export const toFigureItem = (r: FigureRow, similar?: SimilarRow[]) => ({
  cite: `[${r.report_year} annual report, p. ${r.page}]`,
  value: Number(r.value),
  unit: r.unit,
  kind: r.kind,
  whoseMoney:
    r.funds && FUNDS_LABEL[r.funds]
      ? `${FUNDS_LABEL[r.funds]}${r.funds_note ? `: ${r.funds_note}` : ""}`
      : undefined,
  approximate: r.at_least ? "at least / about" : undefined,
  cumulative: r.cumulative
    ? `multi-year ${r.period_from ? `${r.period_from}–${r.period_to ?? r.report_year}` : "total"}`
    : undefined,
  description: r.description,
  project: r.project ?? undefined,
  places: r.places || undefined,
  regions: r.regions ?? undefined,
  programs: r.programs ?? undefined,
  quote: r.quote,
  similarFiguresInOtherReports: similar?.map((x) => ({
    cite: `[${x.report_year} annual report, p. ${x.page}]`,
    value: Number(x.value),
    quote: x.quote,
  })),
});

export type FigureItem = ReturnType<typeof toFigureItem>;
