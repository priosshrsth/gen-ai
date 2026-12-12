import { indexToolOutputs, splitClaims, type OutputIndex } from "./local-check.evidence";
import { answerNumbers, type ParsedNumber } from "./numbers";

// Checks that each cited sentence's numbers are on the page it cites. A citation can name a page
// the tools really returned and still be wrong: "$3 million [2022 annual report, p. 6]" when p. 6
// is where the $11 million is, and the $3 million is on p. 7. The page-exists check passes that.
//
// When the sentence's numbers are all on exactly one other returned page, code moves the citation
// there (fixCitations). When they aren't, or several pages fit, the citation is reported as
// unverified (citationMismatches), and the agent, fact-check and answer note treat it like any
// other bad citation. Numbers found only in uncited results (range totals, the calculator) are
// fine: they're computed, so no page prints them.

export type CiteMove = { claim: string; from: string; to: string; numbers: string[] };
export type CiteMismatch = { claim: string; cites: string[]; numbers: string[]; foundOn: string[] };

const matches = (record: ParsedNumber[], n: ParsedNumber) =>
  record.some(
    (r) =>
      (n.percent ? r.percent : true) &&
      Math.abs(Math.abs(r.value) - Math.abs(n.value)) <= n.tolerance,
  );

type Pages = { byCite: Map<string, ParsedNumber[][]>; uncited: ParsedNumber[][] };

function pagesOf(index: OutputIndex): Pages {
  const numbersOf = new Map(index.all.map((r) => [r.text, r.numbers]));
  const cited = new Set<string>();
  const byCite = new Map<string, ParsedNumber[][]>();
  for (const [cite, records] of index.byCite) {
    byCite.set(
      cite,
      records.map((t) => {
        cited.add(t);
        return numbersOf.get(t) ?? [];
      }),
    );
  }
  const uncited = index.all.filter((r) => !cited.has(r.text)).map((r) => r.numbers);
  return { byCite, uncited };
}

/** How far a page's numbers are from the sentence's: 0 when it prints them exactly. */
function distance(pages: Pages, cite: string, numbers: ParsedNumber[]): number {
  const records = (pages.byCite.get(cite) ?? []).flat();
  return numbers.reduce((sum, n) => {
    const gaps = records
      .filter((r) => (n.percent ? r.percent : true))
      .map((r) => Math.abs(Math.abs(r.value) - Math.abs(n.value)) / Math.max(Math.abs(n.value), 1));
    return sum + Math.min(...gaps);
  }, 0);
}

const onPage = (pages: Pages, cite: string, n: ParsedNumber) =>
  (pages.byCite.get(cite) ?? []).some((rec) => matches(rec, n));

type ClaimCheck = {
  claim: string;
  cites: string[];
  missing: ParsedNumber[];
  all: ParsedNumber[];
  candidates: string[];
};

function checkClaims(answer: string, outputs: string[]): ClaimCheck[] {
  const pages = pagesOf(indexToolOutputs(outputs));
  const out: ClaimCheck[] = [];
  for (const claim of splitClaims(answer)) {
    // Only judge citations whose page we can see the records of.
    if (!claim.cites.some((c) => pages.byCite.has(c))) continue;
    const all = answerNumbers(claim.text);
    const missing = all.filter(
      (n) =>
        !claim.cites.some((c) => onPage(pages, c, n)) &&
        !pages.uncited.some((rec) => matches(rec, n)),
    );
    if (!missing.length) continue;
    // Pages that hold every number of the sentence, closest match first: "$3 million" also fits
    // any line from $2.5M to $3.5M, but a page printing exactly $3,000,000 is the one meant.
    // Numbers no page prints (the answer's own arithmetic) are the number check's business; the
    // pages are judged on the rest.
    const printed = all.filter((n) => [...pages.byCite.keys()].some((c) => onPage(pages, c, n)));
    const fits = printed.length
      ? [...pages.byCite.keys()].filter((c) => printed.every((n) => onPage(pages, c, n)))
      : [];
    const score = new Map(fits.map((c) => [c, distance(pages, c, printed)]));
    const best = Math.min(...score.values());
    const candidates = fits.filter((c) => score.get(c) === best);
    out.push({ claim: claim.text, cites: claim.cites, missing, all, candidates });
  }
  return out;
}

/** Moves a single wrong citation to the one returned page that holds all the sentence's numbers. */
// "(2018 annual report, p. 9)" or "(2018 Annual Report, page 9; 2019 annual report, p. 3)".
const ONE_REF = String.raw`(\d{4}) annual report,? (?:p\.|pp\.|page) ?(\d+)`;
const PAREN_REFS = new RegExp(String.raw`\((${ONE_REF}(?:\s*[;,]\s*${ONE_REF})*)\)`, "gi");

/**
 * Markdown images out: the model has no images to show, so "![Chart](chart_placeholder)" is a
 * broken picture in the app. Charts reach the user separately (show_chart).
 */
export function stripImages(text: string): string {
  return text
    .replace(/^[ \t]*!\[[^\]]*\]\([^)]*\)[ \t]*\n?/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "");
}

/** Parenthesized report references become bracketed citations, the form every check reads. */
export function bracketCitations(text: string): string {
  return text.replace(PAREN_REFS, (_m, inner: string) => {
    const refs = [...inner.matchAll(new RegExp(ONE_REF, "gi"))].map(
      (r) => `${r[1]} annual report, p. ${r[2]}`,
    );
    return `[${refs.join("; ")}]`;
  });
}

export function fixCitations(
  original: string,
  outputs: string[],
): { text: string; moved: CiteMove[] } {
  const answer = bracketCitations(stripImages(original));
  let text = answer;
  const moved: CiteMove[] = [];
  for (const c of checkClaims(answer, outputs)) {
    const [from] = c.cites;
    const [to] = c.candidates;
    if (c.cites.length !== 1 || c.candidates.length !== 1 || !from || !to) continue;
    if (!c.claim.includes(from) || !text.includes(c.claim)) continue; // not in the canonical form
    text = text.replace(c.claim, c.claim.replace(from, to));
    moved.push({ claim: c.claim, from, to, numbers: c.missing.map((n) => n.text) });
  }
  return { text: withSources(dropInventedCites(text, outputs), outputs), moved };
}

/**
 * "[2019 annual report, p. 6] [2019 annual report, p. 9]" where the tools never returned p. 9:
 * the invented citation goes when the sentence keeps a real one that prints its numbers.
 */
function dropInventedCites(answer: string, outputs: string[]): string {
  const returned = new Set(outputs.join("\n").match(/\[\d{4} annual report, p\. \d+\]/g) ?? []);
  const pages = pagesOf(indexToolOutputs(outputs));
  let text = answer;
  for (const claim of splitClaims(answer)) {
    const invented = claim.cites.filter((c) => !returned.has(c));
    const real = claim.cites.filter((c) => pages.byCite.has(c));
    const numbers = answerNumbers(claim.text);
    const backed = real.some(
      (c) => numbers.length > 0 && numbers.every((n) => onPage(pages, c, n)),
    );
    if (!invented.length || !backed || !text.includes(claim.text)) continue;
    let fixed = claim.text;
    for (const c of invented) fixed = fixed.replace(new RegExp(`\\s*${escape(c)}`), "");
    text = text.replace(claim.text, fixed);
  }
  return text;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PRECISE = (n: ParsedNumber) =>
  !n.plain && n.tolerance / Math.max(Math.abs(n.value), 1) <= 0.005;

/**
 * An answer with figures but no citations at all (a small model sometimes drops them from a
 * table, even when asked again): code adds a Sources line naming the pages that print its exact
 * figures. Only precise figures count ("$14,292,603", not "$2 million", which fits many lines).
 */
function withSources(answer: string, outputs: string[]): string {
  if (/\[\d{4} annual report, p\. \d+\]/.test(answer)) return answer;
  const pages = pagesOf(indexToolOutputs(outputs));
  const cites = new Set<string>();
  for (const n of answerNumbers(answer).filter(PRECISE)) {
    for (const c of pages.byCite.keys()) if (onPage(pages, c, n)) cites.add(c);
  }
  if (!cites.size) return answer;
  return `${answer.trimEnd()}\n\nSources (pages that print these figures): ${[...cites].join(" ")}`;
}

/** Cited sentences whose numbers aren't on the cited page (after fixCitations, the ones it couldn't move). */
/** `derived`: number texts that are checked arithmetic ("$25,067"), so no page has to print them. */
export function citationMismatches(
  answer: string,
  outputs: string[],
  derived: ReadonlySet<string> = new Set(),
): CiteMismatch[] {
  return checkClaims(answer, outputs)
    .map((c) => ({
      claim: c.claim,
      cites: c.cites,
      numbers: c.missing.map((n) => n.text).filter((t) => !derived.has(t)),
      // Pages that print the sentence's numbers, other than the ones it cites.
      foundOn: c.candidates.filter((p) => !c.cites.includes(p)),
    }))
    .filter((m) => m.numbers.length > 0);
}
