// Parsing numbers out of answers and tool results: "$19.2 million", "17,351 acres", "95.2%".
// Shared by verify-answer.ts, cite-check.ts and the local checker.

// Answers use square brackets only for citations, so every bracketed text (except a markdown
// link's text) is one: "[2024 annual report, p. 12]".
export const CITATION_BLOCK = /\[([^\]]+)\](?!\()/g;

const SCALE: Record<string, number> = {
  thousand: 1e3,
  k: 1e3,
  million: 1e6,
  m: 1e6,
  mm: 1e6,
  billion: 1e9,
  b: 1e9,
  bn: 1e9,
};

// A number with optional sign, $, thousands separators, decimals and a unit after it.
const NUMBER =
  /([-−–]\s?)?(\$\s?)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\+?\s?(?:%|percent\b|thousand\b|million\b|billion\b|bn\b|mm\b|[kKmMbB]\b))?/g;
const PERCENT_RANGE = /^\s*(?:[–-]|to)\s*\d[\d,]*(?:\.\d+)?\s?(?:%|percent\b)/;
// "$1.4–$10.6 million", "$275 to $280 million": the scale after the range applies to both ends.
const SCALED_RANGE =
  /^\s*(?:[–-]|to)\s*\$?\s?\d[\d,]*(?:\.\d+)?\s?(thousand|million|billion|bn|mm|[kKmMbB])\b/;

// "about $25,000" for 25,067: a rounded figure, as precise as its last non-zero digit.
const APPROX_BEFORE = /\b(?:about|roughly|around|approximately|some)\s*~?\s*$/i;
function roundedTolerance(n: ParsedNumber): ParsedNumber {
  const zeros = /0+$/.exec(String(Math.round(Math.abs(n.value))))?.[0].length ?? 0;
  return zeros ? { ...n, tolerance: Math.max(n.tolerance, 10 ** zeros / 2) } : n;
}

export type ParsedNumber = {
  text: string;
  value: number;
  tolerance: number;
  percent: boolean;
  plain: boolean;
};

export function parseNumbers(text: string): ParsedNumber[] {
  const out: ParsedNumber[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const before = text[(m.index ?? 0) - 1] ?? "";
    // Inside a word or a version string; but "1.4–$10.6" is a range, its dash not a minus sign.
    if (/[\w.]/.test(before) && !(m[1] && /[\d%]/.test(before))) continue;
    const after = text.slice((m.index ?? 0) + m[0].length);
    if (/^(?:st|nd|rd|th)\b/i.test(after)) continue; // an ordinal: "25th anniversary"
    const parsed = toParsed(m, after);
    out.push(APPROX_BEFORE.test(text.slice(0, m.index)) ? roundedTolerance(parsed) : parsed);
  }
  return out;
}

/** The number's unit, or the one at the end of its range ("$1.4–$10.6 million"). */
function unitOf(rawUnit: string, after: string, dollar: boolean): string {
  const own = rawUnit.replace("+", "").trim(); // "$50+ million": at least $50M
  // Only a dollar range: "FY 2018 to $59.2 million" is a year, then an amount.
  const fromRange = dollar ? (SCALED_RANGE.exec(after)?.[1] ?? "") : "";
  return (own || fromRange).toLowerCase();
}

function toParsed(m: RegExpMatchArray, after: string): ParsedNumber {
  const [whole, , dollar, intPart = "", decimals = "", rawUnit = ""] = m;
  const unit = unitOf(rawUnit, after, Boolean(dollar));
  const base = Number(`${intPart.replace(/,/g, "")}${decimals}`);
  const scale = SCALE[unit] ?? 1;
  const step = decimals ? 10 ** -(decimals.length - 1) : 1; // the last printed digit's size
  const inPercentRange = PERCENT_RANGE.test(after); // "90–96%": the first number is a percent too
  return {
    text: whole.trim(),
    value: base * scale,
    tolerance: (step / 2) * scale + 1e-9,
    percent: unit === "%" || unit === "percent" || inPercentRange,
    plain: !dollar && !unit && !intPart.includes(",") && !decimals && !inPercentRange,
  };
}

/** Numbers to check in the answer: skips citations, list markers, years and small counts. */
export function answerNumbers(answer: string): ParsedNumber[] {
  const text = answer
    .replace(CITATION_BLOCK, " ")
    .replace(/^\s*\d+[.)]\s/gm, " ") // "1. " list markers
    .replace(/\bpp?\.\s*\d+(?:\s*[–-]\s*\d+)?/gi, " ") // stray page references
    // names, not amounts: "Form 990", "501(c)(3)"
    .replace(/\b(?:IRS\s+)?Form\s+\d+[A-Z-]*|\b501\s?\(c\)(?:\s?\(\d+\))?/gi, " ");
  return parseNumbers(text).filter(
    (n) =>
      !(n.plain && n.value >= 1900 && n.value <= 2100) && // a year
      !(n.plain && n.value < 10), // "3 years", "4 categories": too common to check
  );
}
