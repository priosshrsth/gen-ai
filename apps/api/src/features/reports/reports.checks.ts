import type { ReportExtraction, StatementLine } from "./reports.extraction";

// Arithmetic checks on an extracted statement column. Used by scripts/reports/validate.ts, and by
// the ingest, which refuses to load a statement that doesn't add up.

type Column = { fiscalYear: number; lines: StatementLine[] };
type Kind = StatementLine["kind"];

const fmt = (n: number) => n.toLocaleString("en-US");
// Printed statements round each line to the dollar, so allow a few dollars of drift per line.
const close = (a: number, b: number, lines: number) => Math.abs(a - b) <= Math.max(2, lines);

const sumOf = (col: Column, kind: Kind) =>
  col.lines.filter((l) => l.kind === kind).reduce((s, l) => s + l.amount, 0);
const countOf = (col: Column, kind: Kind) => col.lines.filter((l) => l.kind === kind).length;
const valueOf = (col: Column, kind: Kind) => col.lines.find((l) => l.kind === kind)?.amount;

/** Total for a group: the printed total if there is one, else the sum of its items (if any). */
function groupTotal(col: Column, item: Kind, total: Kind): number | undefined {
  return valueOf(col, total) ?? (countOf(col, item) ? sumOf(col, item) : undefined);
}

type Sum = { label: string; parts: number; printed: number | undefined; lines: number };

/** "These items add up to that printed total": one rule per group of items. */
function itemSum(col: Column, label: string, item: Kind, total: Kind): Sum | null {
  const n = countOf(col, item);
  return n ? { label, parts: sumOf(col, item), printed: valueOf(col, total), lines: n } : null;
}

/** A sum of two known values, checked against a printed one. */
function pairSum(
  label: string,
  a: number | undefined,
  b: number | undefined,
  printed: number | undefined,
): Sum | null {
  return a !== undefined && b !== undefined ? { label, parts: a + b, printed, lines: 2 } : null;
}

function revenueSum(col: Column): Sum | null {
  const contributions = groupTotal(col, "contribution_item", "contributions_total") ?? 0;
  if (!countOf(col, "revenue_item") && !contributions) return null;
  return {
    label: "revenue",
    parts: contributions + sumOf(col, "revenue_item"),
    printed: valueOf(col, "revenue_total"),
    lines: countOf(col, "revenue_item") + 1,
  };
}

export function checkColumn(col: Column): string[] {
  const revenue = valueOf(col, "revenue_total");
  const expenses = valueOf(col, "expense_total");
  const sums = [
    itemSum(col, "contributions", "contribution_item", "contributions_total"),
    revenueSum(col),
    itemSum(col, "program spending", "program_item", "program_total"),
    itemSum(col, "support services", "support_item", "support_total"),
    pairSum(
      "total expenses",
      groupTotal(col, "program_item", "program_total"),
      groupTotal(col, "support_item", "support_total"),
      expenses,
    ),
    pairSum(
      "net change (revenue − expenses)",
      revenue,
      expenses === undefined ? undefined : -expenses,
      valueOf(col, "net_change"),
    ),
    pairSum(
      "ending net assets",
      valueOf(col, "net_assets_beginning"),
      valueOf(col, "net_change"),
      valueOf(col, "net_assets_end"),
    ),
  ];

  const problems = sums
    .filter((s): s is Sum & { printed: number } => s !== null && s.printed !== undefined)
    .filter((s) => !close(s.parts, s.printed, s.lines))
    .map(
      (s) =>
        `${s.label}: parts add up to ${fmt(s.parts)}, printed ${fmt(s.printed)} (off by ${fmt(s.printed - s.parts)})`,
    );

  // A balance-sheet-only column (no revenue or spending lines) is fine; a half-read one isn't.
  if (hasActivities(col)) {
    if (revenue === undefined) problems.push("no revenue_total line");
    if (expenses === undefined) problems.push("no expense_total line");
  }
  return problems;
}

const ACTIVITY_KINDS = new Set<Kind>([
  "contribution_item",
  "contributions_total",
  "revenue_item",
  "revenue_total",
  "program_item",
  "program_total",
  "support_item",
  "support_total",
  "expense_total",
]);

/** Whether the column has the statement of activities (money in and out), not just the balance sheet. */
export const hasActivities = (col: Column) => col.lines.some((l) => ACTIVITY_KINDS.has(l.kind));

// The balance sheet too: the 2025 report printed FY2024 cash and investments as $74,047,232,
// the 2024 report as $73,658,426, and nothing said so.
type Compared = Kind | "cash";
const COMPARED: Compared[] = [
  "revenue_total",
  "contributions_total",
  "expense_total",
  "program_total",
  "net_assets_end",
  "assets_total",
  "liabilities_total",
  "cash",
];
const comparedValue = (col: Column, kind: Compared) =>
  kind === "cash"
    ? col.lines.find((l) => l.kind === "other" && /^cash/i.test(l.label))?.amount
    : valueOf(col, kind);

/** Notes where two reports print different totals for the same fiscal year. */
export function compareYears(reports: ReportExtraction[]): string[] {
  return restatements(reports).map((r) => r.note);
}

const KIND_WORDS: Partial<Record<Compared, string>> = {
  assets_total: "total assets",
  liabilities_total: "total liabilities",
  cash: "cash and investments",
  revenue_total: "total revenue",
  contributions_total: "total contributions",
  expense_total: "total expenses",
  program_total: "program spending",
  net_assets_end: "ending net assets",
};

/**
 * One plain-English note per fiscal year that a later report printed differently, naming exactly
 * which totals differ, e.g. "2018: only ending net assets differ: $59,166,681 in the 2018 report,
 * $58,999,482 in the 2019 report. The other compared totals match."
 */
export function restatements(
  reports: ReportExtraction[],
  // Where a report prints an amount, e.g. "[2019 annual report, p. 9]" (ingest reads the PDFs).
  citeFor: (reportYear: number, amount: number) => string | null = () => null,
): { fiscalYear: number; note: string }[] {
  const at = (report: number, amount: number) => {
    const cite = citeFor(report, amount);
    return cite ? `$${fmt(amount)} ${cite}` : `$${fmt(amount)} in the ${report} report`;
  };
  const seen = new Map<string, { report: number; amount: number }>();
  const diffs = new Map<number, string[]>();
  for (const r of [...reports].sort((a, b) => a.reportYear - b.reportYear)) {
    for (const col of r.statement?.columns ?? []) {
      for (const kind of COMPARED) {
        const amount = comparedValue(col, kind);
        if (amount === undefined) continue;
        const key = `${col.fiscalYear}:${kind}`;
        const prev = seen.get(key);
        if (prev && !close(prev.amount, amount, 2)) {
          const list = diffs.get(col.fiscalYear) ?? [];
          list.push(
            `${KIND_WORDS[kind] ?? kind}: ${at(prev.report, prev.amount)}, ${at(r.reportYear, amount)}`,
          );
          diffs.set(col.fiscalYear, list);
        }
        seen.set(key, { report: r.reportYear, amount });
      }
    }
  }
  return [...diffs].map(([fiscalYear, list]) => ({
    fiscalYear,
    // Not "the later figure is used": the figures shown come from the report with the full
    // statement for the year (its cite), usually that year's own report.
    note: `${fiscalYear} was restated: a later report printed different numbers for these totals: ${list.join("; ")}. The other totals compared (revenue, contributions, expenses, program spending, ending net assets, total assets, total liabilities, cash) match; other lines were not compared. The figures given for ${fiscalYear} are from the report its citation names; give both printed figures when quoting one of these.`,
  }));
}
