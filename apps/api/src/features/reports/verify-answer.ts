// Checks a finished answer against what the tools returned in that turn: every number the answer
// states must appear in a tool result (allowing for the answer's own rounding, e.g. "$19.2
// million" for 19,205,805), every citation must name a report page a tool returned, and required
// financial caveats (unaudited, restated years) must not be dropped.
//
// This is code, not a model: it can't be talked out of a mismatch.

import { citationMismatches } from "./cite-check";
import { derivedNumbers } from "./derived-numbers";
import { answerNumbers, CITATION_BLOCK, parseNumbers, type ParsedNumber } from "./numbers";

export { answerNumbers, parseNumbers, type ParsedNumber } from "./numbers";

export type Verification = {
  numbersChecked: number;
  unverifiedNumbers: string[];
  citationsChecked: number;
  unverifiedCitations: string[];
  falseClaims: string[];
  missingCaveats: string[];
  calculated?: string[]; // the answer's own arithmetic on report figures, checked: "$25,067 (3,892,310 − 3,867,243)"
};

// Claims known to be false for these reports, whatever the model was told.
// Judged per sentence; `unless` lets a sentence that denies or merely mentions the claim through.
const FALSE_CLAIMS: { pattern: RegExp; unless?: RegExp; why: string }[] = [
  {
    pattern: /(?<!un)\baudited\b/i,
    // "not an audited accounting", "I can't call these audited", "audited statements are
    // available from TPWF", "the Form 990 would show it"
    unless:
      /\b(?:not|no|never|without|cannot|rather than|instead of)\b|n't\b|\b(?:available|request\w*|contact\w*|990|would)\b/i,
    why: 'calls the statements "audited": every statement in these reports is unaudited',
  },
];

const makesClaim = (answer: string, c: (typeof FALSE_CLAIMS)[number]) =>
  answer
    .split(/(?<=[.!?])\s+|\n+/)
    .some((sentence) => c.pattern.test(sentence) && !c.unless?.test(sentence));

// Page references written outside a citation, e.g. "(see pages 15–17)": unverifiable.
const LOOSE_PAGE_REF = /\b(?:pages?\s+\d+(?:\s*[–-]\s*\d+)?|pp?\.\s*\d+(?:\s*[–-]\s*\d+)?)/gi;
// One citation inside a block: "2024 annual report, p. 12" ("[2018 report, p. 6; 2019 report, p. 3]").
const CITATION = /^\s*(\d{4})\s+(?:annual\s+)?report,?\s*p\.?\s*(\d+)\s*$/i;
const SOURCE_CITATION = /(\d{4}) annual report, p\. (\d+)/g;

function sourceValues(sources: string[]): { all: number[]; percents: number[] } {
  const all: number[] = [];
  const percents: number[] = [];
  for (const n of sources.flatMap(parseNumbers)) {
    all.push(Math.abs(n.value));
    if (n.percent) percents.push(n.value);
  }
  return { all, percents };
}

function collectFinancialMeta(financialSources: string[]) {
  const finCites = new Set<string>();
  const yearToFinCite = new Map<string, string>();
  const restatedYears = new Set<string>();
  for (const s of financialSources) {
    for (const m of s.matchAll(SOURCE_CITATION)) finCites.add(`${m[1]}:${m[2]}`);
    for (const m of s.matchAll(/FY (\d{4}) \[(\d{4}) annual report, p\. (\d+)\]/g)) {
      if (m[1] && m[2] && m[3]) yearToFinCite.set(m[1], `${m[2]}:${m[3]}`);
    }
    for (const m of s.matchAll(/\b(\d{4}) was restated\b/gi)) {
      if (m[1]) restatedYears.add(m[1]);
    }
  }
  return { finCites, yearToFinCite, restatedYears };
}

/** Deterministic check for required financial caveats present in the turn's tool outputs. */
function checkMissingCaveats(answer: string, sources: string[]): string[] {
  const financialSources = sources.filter(
    (s) => s.includes("FINANCIAL STATEMENTS —") || /"fiscalYear"\s*:/.test(s),
  );
  if (!financialSources.length) return [];

  const { finCites, yearToFinCite, restatedYears } = collectFinancialMeta(financialSources);
  const answerCites = new Set([...answer.matchAll(SOURCE_CITATION)].map((m) => `${m[1]}:${m[2]}`));
  const citesFinancials = [...answerCites].some((c) => finCites.has(c));
  const missing: string[] = [];

  if (citesFinancials && !/\bunaudited\b/i.test(answer)) {
    missing.push("quotes financial statements without stating they are unaudited");
  }
  for (const year of restatedYears) {
    const finCite = yearToFinCite.get(year);
    const citedThisYear = finCite ? answerCites.has(finCite) : citesFinancials;
    if (
      citedThisYear &&
      new RegExp(`\\b${year}\\b`).test(answer) &&
      !/\brestat|differ|revised|later report/i.test(answer)
    ) {
      missing.push(`quotes restated year ${year} without noting the restatement`);
    }
  }
  return missing;
}

export function verifyAnswer(answer: string, sources: string[]): Verification {
  const { all, percents } = sourceValues(sources);
  const numbers = answerNumbers(answer);
  const isInSources = (n: ParsedNumber) =>
    (n.percent ? percents : all).some((s) => Math.abs(s - Math.abs(n.value)) <= n.tolerance);
  const missing = numbers.filter((n) => !isInSources(n));
  // Numbers that aren't printed anywhere but are correct arithmetic on verified ones.
  const derived = derivedNumbers(
    missing,
    numbers.filter((n) => !missing.includes(n)),
    all,
  );
  const unverifiedNumbers = missing.filter((n) => !derived.has(n)).map((n) => n.text);
  const calculated = [...derived].map(([n, how]) => `${n.text} (${how})`);

  const known = new Set<string>();
  for (const s of sources)
    for (const m of s.matchAll(SOURCE_CITATION)) known.add(`${m[1]}:${m[2]}`);
  const unverifiedCitations: string[] = [];
  let citationsChecked = 0;
  for (const block of answer.matchAll(CITATION_BLOCK)) {
    for (const part of (block[1] ?? "").split(/[;,](?=\s*\d{4}\b)/)) {
      citationsChecked++;
      const m = CITATION.exec(part);
      if (!m || !known.has(`${m[1]}:${m[2]}`)) unverifiedCitations.push(`[${part.trim()}]`);
    }
  }

  // A real page, but the sentence's numbers aren't on it.
  const derivedTexts = new Set([...derived.keys()].map((n) => n.text));
  for (const m of citationMismatches(answer, sources, derivedTexts)) {
    const where = m.foundOn.length
      ? ` (it is on ${m.foundOn.join(" and ")})`
      : " (no page the tools returned prints it)";
    unverifiedCitations.push(
      `${m.cites.join(" ")} for ${m.numbers.join(", ")}: not on the cited page${where}`,
    );
  }

  // Name a real citation as the example: a template like "[YYYY …]" gets copied into answers.
  const example = sources.join(" ").match(SOURCE_CITATION)?.[0] ?? "2025 annual report, p. 11";
  for (const m of answer.replace(CITATION_BLOCK, " ").matchAll(LOOSE_PAGE_REF)) {
    citationsChecked++;
    unverifiedCitations.push(`"${m[0]}" (write citations in square brackets, like [${example}])`);
  }

  return {
    numbersChecked: numbers.length,
    calculated: [...new Set(calculated)],
    unverifiedNumbers: [...new Set(unverifiedNumbers)],
    citationsChecked,
    unverifiedCitations: [...new Set(unverifiedCitations)],
    falseClaims: FALSE_CLAIMS.filter((c) => makesClaim(answer, c)).map((c) => c.why),
    missingCaveats: checkMissingCaveats(answer, sources),
  };
}

function calculatedNote(v: Verification): string {
  if (!v.calculated?.length) return "";
  return ` ${v.calculated.length === 1 ? "One number is" : `${v.calculated.length} numbers are`} the assistant's own arithmetic on report figures, and the arithmetic checks out: ${v.calculated.join("; ")}.`;
}

/** The note shown under the answer. */
export function verificationNote(v: Verification): string {
  const missingCaveats = v.missingCaveats ?? [];
  if (
    !v.unverifiedNumbers.length &&
    !v.unverifiedCitations.length &&
    !v.falseClaims.length &&
    !missingCaveats.length
  ) {
    if (!v.numbersChecked && !v.citationsChecked) return "";
    return `\n\n---\n✅ **Source check:** all ${v.numbersChecked} numbers and ${v.citationsChecked} citations in this answer match the report data.${calculatedNote(v)}`;
  }
  const lines = [
    "\n\n---\n⚠️ **Source check:** parts of this answer could not be matched to the report data. Treat them as unverified:",
  ];
  if (v.unverifiedNumbers.length)
    lines.push(
      `- **Numbers not found in the sources** (misread, or the assistant's own calculation): ${v.unverifiedNumbers.join(", ")}`,
    );
  if (v.unverifiedCitations.length)
    lines.push(
      `- **Citations that don't match the report data:** ${v.unverifiedCitations.join("; ")}`,
    );
  if (v.falseClaims.length)
    lines.push(`- **Known to be wrong:** this answer ${v.falseClaims.join("; ")}`);
  if (missingCaveats.length)
    lines.push(`- **Missing caveats:** this answer ${missingCaveats.join("; ")}`);
  return lines.join("\n");
}
