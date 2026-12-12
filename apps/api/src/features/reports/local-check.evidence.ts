import { answerNumbers, parseNumbers, type ParsedNumber } from "./numbers";

// Pure text splitting, citation extraction, and evidence indexing for local-check.service.ts.

const CITE_BLOCK = /\[([^\]]+)\](?!\()/g;
const SINGLE_CITE = /^\s*(\d{4})\s+(?:annual\s+)?report,?\s*p\.?\s*(\d+)\s*$/i;
const ANY_CITE = /(\d{4})\s+(?:annual\s+)?report,?\s*p\.?\s*(\d+)/gi;
export const EVIDENCE_CHARS = 8000;

export type Claim = { text: string; cites: string[]; context?: string };
export type ClaimVerdict = Claim & {
  verdict: "supported" | "partial" | "unsupported" | "no_source";
  problem?: string;
};

/** Extracts canonical "[YYYY annual report, p. N]" strings, including semicolon multi-cites. */
export function extractCites(text: string): string[] {
  const cites: string[] = [];
  for (const block of text.matchAll(CITE_BLOCK)) {
    for (const part of (block[1] ?? "").split(/[;,](?=\s*\d{4}\b)/)) {
      const m = SINGLE_CITE.exec(part);
      if (m) cites.push(`[${m[1]} annual report, p. ${m[2]}]`);
    }
  }
  return [...new Set(cites)];
}

// ---------- Splitting an answer into claims ----------

const isTableSep = (line: string) => /^\|?[\s:|-]+\|?$/.test(line) && line.includes("-");
const isBoldSubheading = (line: string) => /^\*\*[^*]+\*\*:?$/.test(line) && !line.includes("[");

function buildContext(section?: string, tableHeader?: string): string | undefined {
  if (section && tableHeader) return `section: ${section} | table columns: ${tableHeader}`;
  if (tableHeader) return tableHeader;
  return section ? `section: ${section}` : undefined;
}

/** Sentences, bullet points and table rows that state something, with citations and heading context. */
export function splitClaims(answer: string): Claim[] {
  const claims: Claim[] = [];
  const lines = answer.split("\n").map((l) => l.trim());
  let section: string | undefined;
  let tableHeader: string | undefined;

  for (const [i, line] of lines.entries()) {
    if (!line || line === "---") {
      tableHeader = undefined;
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      section = line.replace(/^#{1,6}\s+/, "").trim();
      tableHeader = undefined;
      continue;
    }
    if (isBoldSubheading(line)) {
      section = line.replace(/^\*\*|\*\*:?$/g, "").trim();
      tableHeader = undefined;
      continue;
    }
    if (!line.startsWith("|")) {
      tableHeader = undefined;
    } else if (isTableSep(line)) {
      continue;
    } else if (isTableSep(lines[i + 1] ?? "")) {
      tableHeader = line;
      continue;
    }

    const pieces = line.startsWith("|") ? [line] : splitSentences(line);
    const context = buildContext(section, tableHeader);
    for (const text of pieces) {
      if (!/[a-z0-9]/i.test(text)) continue;
      claims.push({ text, cites: extractCites(text), context });
    }
  }
  return claims;
}

function splitSentences(line: string): string[] {
  // Split after sentence punctuation + any trailing citation block (including multi-cites),
  // but never right after a single-letter initial like "S. Reed Morian".
  return line
    .split(/(?<!\b[A-Z]\.)(?<=[.!?](?:\s*\[[^\]]+\])*)\s+(?=[A-Z*"“(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const STATES_A_NUMBER =
  /\$\s?\d|\d[\d,]*(?:\.\d+)?\s?(?:%|percent|million|billion|acres?)|\b\d{1,3}(?:,\d{3})+\b/i;
const STATES_A_YEAR = /\b(?:199\d|20[0-2]\d)\b/;
const IS_ABSTENTION =
  /\b(?:don't|do not|doesn't|does not|no mention|not mentioned|no financial statement|no data|not cover|no information|no record|unavailable|missing)\b/i;

export const needsCheck = (c: Claim) =>
  c.cites.length > 0 ||
  STATES_A_NUMBER.test(c.text) ||
  (STATES_A_YEAR.test(c.text) && !IS_ABSTENTION.test(c.text));

// ---------- Indexing tool outputs (both JSON and compact formatted text) ----------

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type IndexedRecord = { text: string; numbers: ParsedNumber[] };

export type OutputIndex = {
  byCite: Map<string, string[]>;
  notes: string[];
  all: IndexedRecord[];
};

function addRecord(
  index: OutputIndex,
  text: string,
  cites: string[],
  seenByCite: Map<string, Set<string>>,
) {
  const clean = text.trim();
  if (!clean) return;
  index.all.push({ text: clean, numbers: parseNumbers(clean) });
  for (const cite of cites) {
    const set = seenByCite.get(cite) ?? new Set<string>();
    if (!set.has(clean)) {
      set.add(clean);
      seenByCite.set(cite, set);
      index.byCite.set(cite, [...(index.byCite.get(cite) ?? []), clean]);
    }
  }
}

function indexJson(node: Json, index: OutputIndex, seen: Map<string, Set<string>>): void {
  if (Array.isArray(node)) {
    for (const item of node) indexJson(item, index, seen);
    return;
  }
  if (!node || typeof node !== "object") return;
  if (typeof node.cite === "string") {
    addRecord(index, JSON.stringify(node), [node.cite], seen);
    if (Array.isArray(node.similarFiguresInOtherReports))
      indexJson(node.similarFiguresInOtherReports, index, seen);
    return;
  }
  if (Array.isArray(node.notes))
    index.notes.push(...node.notes.filter((n): n is string => typeof n === "string"));
  if (node.totals && typeof node.totals === "object")
    addRecord(index, `totals: ${JSON.stringify(node.totals)}`, [], seen);
  for (const val of Object.values(node)) indexJson(val, index, seen);
}

function indexFormattedText(output: string, index: OutputIndex, seen: Map<string, Set<string>>) {
  const blocks = output
    .split(
      /\n\n---\n\n|\n(?=(?:FY \d{4} |Passage \d+ — |- \[\d{4} |Notes:|Totals:|MISSING YEARS))/g,
    )
    .map((b) => b.trim())
    .filter(Boolean);
  for (const block of blocks) {
    if (block.startsWith("Notes:")) {
      for (const line of block.split("\n").slice(1)) {
        const note = line.replace(/^-\s*/, "").trim();
        if (note) index.notes.push(note);
      }
      continue;
    }
    const cites = [...block.matchAll(ANY_CITE)].map((m) => `[${m[1]} annual report, p. ${m[2]}]`);
    addRecord(index, block, [...new Set(cites)], seen);
  }
}

/** Indexes tool outputs (JSON or compact text) by citation and parsed numbers, plus notes. */
export function indexToolOutputs(outputs: string[]): OutputIndex {
  const index: OutputIndex = { byCite: new Map(), notes: [], all: [] };
  const seen = new Map<string, Set<string>>();
  for (const output of outputs) {
    const trimmed = output.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        indexJson(JSON.parse(trimmed) as Json, index, seen);
        continue;
      } catch {
        // fall through to text indexing
      }
    }
    indexFormattedText(output, index, seen);
  }
  return index;
}

function matchesAnyNumber(recordNums: ParsedNumber[], claimNums: ParsedNumber[]): boolean {
  for (const c of claimNums) {
    const matched = recordNums.some(
      (r) =>
        (c.percent ? r.percent : true) &&
        Math.abs(Math.abs(r.value) - Math.abs(c.value)) <= c.tolerance,
    );
    if (matched) return true;
  }
  return false;
}

/** Individual records a claim cites; falls back to number matching when uncited or unindexed. */
export function evidenceRecordsFor(claim: Claim, index: OutputIndex): string[] {
  const records = new Set(claim.cites.flatMap((c) => index.byCite.get(c) ?? []));
  if (!records.size) {
    const claimNums = answerNumbers(claim.text);
    if (claimNums.length) {
      for (const r of index.all) {
        if (matchesAnyNumber(r.numbers, claimNums)) records.add(r.text);
      }
    }
  }
  return [...records];
}

/** The records a claim cites, plus any record containing one of its numbers (rounded or exact). */
export function evidenceFor(claim: Claim, index: OutputIndex): string {
  const records = evidenceRecordsFor(claim, index);
  let text = "";
  for (const rec of records) {
    const next = text ? `${text}\n\n${rec}` : rec;
    if (next.length > EVIDENCE_CHARS) {
      if (!text) text = `${rec.slice(0, EVIDENCE_CHARS)}…`;
      break;
    }
    text = next;
  }
  const notes = index.notes.length
    ? `\n\nNotes that come with the data:\n- ${[...new Set(index.notes)].join("\n- ")}`
    : "";
  return text ? text + notes : "";
}

/** The answer with ⚠️ after each flagged claim, so the reader sees exactly which parts. */
export function markFlagged(answer: string, flagged: ClaimVerdict[]): string {
  let marked = answer;
  for (const f of flagged)
    if (marked.includes(f.text)) marked = marked.replace(f.text, `${f.text} ⚠️`);
  return marked;
}
