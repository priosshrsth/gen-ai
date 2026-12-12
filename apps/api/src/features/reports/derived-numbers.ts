import type { ParsedNumber } from "./numbers";

// An answer may do arithmetic on report figures: "corporations gave $25,067 more than individuals",
// "an 877.5% jump". Such a number isn't printed anywhere, so the source check flags it, even when
// it's right. This checks the arithmetic instead: a number is accepted when it is exactly a sum or
// difference of up to three numbers the answer already verified, a share of one in another, or a
// percent change. Only precise numbers qualify ("$25,067", "83.1%"), not "$2 million", which
// would match too many combinations by chance.

const MAX_RELATIVE_ROUNDING = 0.005; // "$15.6 million" (±0.3%) qualifies; "$2 million" (±25%) doesn't

const fmt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

type Candidate = { value: number; how: string };

function sumsAndDifferences(pool: number[]): Candidate[] {
  const out: Candidate[] = [];
  for (let i = 0; i < pool.length; i++) {
    const a = pool[i] ?? 0;
    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j] ?? 0;
      out.push({ value: a + b, how: `${fmt(a)} + ${fmt(b)}` });
      out.push({ value: Math.abs(a - b), how: `${fmt(Math.max(a, b))} − ${fmt(Math.min(a, b))}` });
      for (let k = j + 1; k < pool.length; k++) {
        const c = pool[k] ?? 0;
        out.push({ value: a + b + c, how: `${fmt(a)} + ${fmt(b)} + ${fmt(c)}` });
      }
    }
  }
  return out;
}

function percents(parts: number[], wholes: number[]): Candidate[] {
  const out: Candidate[] = [];
  for (const a of parts) {
    for (const b of wholes) {
      if (!b || a === b) continue;
      out.push({ value: (a / b) * 100, how: `${fmt(a)} ÷ ${fmt(b)}` });
      out.push({ value: ((a - b) / b) * 100, how: `change from ${fmt(b)} to ${fmt(a)}` });
    }
  }
  return out;
}

const fits = (n: ParsedNumber, c: Candidate) =>
  Math.abs(Math.abs(n.value) - Math.abs(c.value)) <= n.tolerance;

/**
 * The unverified numbers that are correct arithmetic, each with how it was worked out.
 * `verified`: numbers in the answer that were found in the sources; `sources`: every source number.
 */
export function derivedNumbers(
  unverified: ParsedNumber[],
  verified: ParsedNumber[],
  sources: number[],
): Map<ParsedNumber, string> {
  const found = new Map<ParsedNumber, string>();
  const precise = (n: ParsedNumber) =>
    n.percent || n.tolerance / Math.max(Math.abs(n.value), 1) <= MAX_RELATIVE_ROUNDING;
  const pool = [...new Set(verified.filter((n) => !n.percent).map((n) => Math.abs(n.value)))];

  // Amounts first (they can feed a percent: "the three together, $15,644,154, are 83.1%").
  const amounts = sumsAndDifferences(pool);
  for (const n of unverified.filter((u) => !u.percent && precise(u))) {
    const hit = amounts.find((c) => fits(n, c));
    if (hit) {
      found.set(n, hit.how);
      pool.push(Math.abs(n.value));
    }
  }
  const shares = percents(pool, [...new Set([...pool, ...sources.map(Math.abs)])]);
  for (const n of unverified.filter((u) => u.percent)) {
    const hit = shares.find((c) => fits(n, c));
    if (hit) found.set(n, hit.how);
  }
  return found;
}
