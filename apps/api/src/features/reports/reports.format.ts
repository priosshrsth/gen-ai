import { balanceLine, rangeSummary } from "./reports-financials.extras";
import type { CategoryTotal, FinancialsResult, YearFinancials } from "./reports-financials.service";
import type {
  CoverageResult,
  FigureItem,
  FindFiguresResult,
  PageResult,
  SearchReportsResult,
} from "./reports.service";

// Compact, qualifier-adjacent formatting for tool outputs. Local models bind qualifiers
// ("CUMULATIVE", "APPROX", "NOT TPWF MONEY", "RESTATED") far more reliably when they sit next to
// the number in plain text instead of scattered across raw JSON keys — and it cuts context tokens
// roughly in half. Every [YYYY annual report, p. N] citation stays verbatim for verify-answer.ts.

const usd = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "n/a"
    : n < 0
      ? `-$${Math.abs(n).toLocaleString("en-US")}`
      : `$${n.toLocaleString("en-US")}`;

/**
 * The years a category total covers, next to the amount, so a one-year line isn't read as a total
 * for the whole range: "FY 2025 only of 2013–2025", "FY 2019–2024", "every year".
 */
export function coveredYears(years: number[], allYears: number[]): string {
  const sorted = [...years].sort((a, b) => a - b);
  if (sorted.length === allYears.length)
    return allYears.length === 1 ? `FY ${sorted[0]}` : "every year in the range";
  const runs: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === (sorted[j] ?? 0) + 1) j++;
    runs.push(i === j ? `${sorted[i]}` : `${sorted[i]}–${sorted[j]}`);
    i = j + 1;
  }
  const span = `${allYears[0]}–${allYears.at(-1)}`;
  return `FY ${runs.join(", ")} only, not all of ${span}`;
}

const fmtVal = (value: number, unit: string) =>
  unit.toLowerCase() === "usd" ? usd(value) : `${value.toLocaleString("en-US")} ${unit}`;

/** Changes in net assets outside revenue/expenses, and the year-end balance sheet. */
function netAssetLines(y: YearFinancials): string[] {
  const lines = y.otherChanges.map(
    (c) => `  Other change in net assets (not revenue or expense): ${c.label}: ${usd(c.amount)}`,
  );
  const b = y.balanceSheet;
  if (b.totalAssets !== null || b.cashAndInvestments !== null)
    lines.push(
      `  Balance sheet at year end${b.cite ? ` ${b.cite} (a different page; cite it for these)` : ""}: total assets ${usd(b.totalAssets)} | total liabilities ${usd(b.totalLiabilities)} | cash and investments ${usd(b.cashAndInvestments)}`,
    );
  return lines;
}

// The printed labels, in plain words: "Development" is fundraising, not program work.
const supportGloss = (label: string) =>
  /develop|fundrais/i.test(label)
    ? " (= fundraising)"
    : /manage|general|admin/i.test(label)
      ? " (= management/administration only)"
      : "";

/** The support split (fundraising vs management), shown even in summary mode. */
function supportPart(y: YearFinancials): string {
  const items = y.expenses.lines.filter((l) => l.group === "support");
  return items.length
    ? ` (${items.map((l) => `${l.label}${supportGloss(l.label)}: ${usd(l.amount)}`).join("; ")})`
    : "";
}

/** Investment income, shown even in summary mode: it explains most big swings in revenue. */
function investmentPart(y: YearFinancials): string {
  const inv = y.revenue.lines.find((l) => /invest/i.test(l.label));
  return inv ? `; investment income: ${usd(inv.amount)}` : "";
}

function yoyLine(yoy: NonNullable<YearFinancials["yoy"]>): string {
  const rev = `${yoy.revenueDelta !== null ? usd(yoy.revenueDelta) : "n/a"} (${yoy.revenueChangePct ?? "n/a"})`;
  const exp = `${yoy.expensesDelta !== null ? usd(yoy.expensesDelta) : "n/a"} (${yoy.expensesChangePct ?? "n/a"})`;
  return `  YoY vs ${yoy.prevYear}: revenue ${rev}; expenses ${exp}`;
}

function formatYear(y: YearFinancials, detailed: boolean): string {
  const lines = [
    `FY ${y.fiscalYear} ${y.cite} (condensed, unaudited):`,
    `  Revenue: ${usd(y.revenue.total)} (contributions: ${usd(y.revenue.contributions)}${investmentPart(y)})`,
    `  Expenses: ${usd(y.expenses.total)} | Program: ${usd(y.expenses.program)} (${y.expenses.programShare ?? "n/a"}) | Support: ${usd(y.expenses.support)} (${y.expenses.supportShare ?? "n/a"})${supportPart(y)}`,
    `  Net change: ${usd(y.netChange)} | Ending net assets: ${usd(y.netAssetsEnd)}${y.netAssetsEndCite ? ` ${y.netAssetsEndCite} (a different page; cite it for ending net assets)` : ""}`,
  ];
  const balance = balanceLine(y);
  if (balance) lines.push(balance);
  lines.push(...netAssetLines(y)); // includes the balance sheet line
  if (y.yoy) lines.push(yoyLine(y.yoy));
  if (y.restated?.length) lines.push(`  RESTATED: ${y.restated.join(" ")}`);

  if (detailed) {
    if (y.revenue.lines.length) {
      const revLines = y.revenue.lines
        .map(
          (l) =>
            `${l.label}: ${usd(l.amount)}${l.shareOfContributions ? ` (${l.shareOfContributions} of contributions)` : ""}`,
        )
        .join("; ");
      lines.push(`  Revenue lines: ${revLines}`);
    }
    if (y.expenses.lines.length) {
      const expLines = y.expenses.lines
        .map(
          (l) => `${l.label} (${l.group}${l.field ? `, field=${l.field}` : ""}): ${usd(l.amount)}`,
        )
        .join("; ");
      lines.push(`  Expense lines: ${expLines}`);
    }
  } else {
    const mapped = y.expenses.lines.filter((l) => l.field);
    if (mapped.length) {
      lines.push(
        `  Field-specific program lines: ${mapped.map((l) => `${l.label} (${l.field}): ${usd(l.amount)}`).join("; ")}`,
      );
    }
  }
  return lines.join("\n");
}

export function formatFinancials(r: FinancialsResult, detail?: "summary" | "lines"): string {
  const detailed = detail === "lines" || (detail === undefined && r.years.length <= 3);
  const out: string[] = [];
  if (!r.years.length) {
    out.push("No financial statements exist for the requested year range.");
  } else {
    const t = r.totals;
    out.push(`FINANCIAL STATEMENTS — ${t.years} (all statements are condensed and UNAUDITED)`);
    out.push(
      `Totals: Revenue ${usd(t.revenue)} | Contributions ${usd(t.contributions)} | Expenses ${usd(t.expenses)} | ` +
        `Program ${usd(t.programSpending)} (${t.programShareOfExpenses ?? "n/a"} of expenses) | ` +
        `Support ${usd(t.supportSpending)} (${t.supportShareOfExpenses ?? "n/a"} of expenses) | ` +
        `Spent/Revenue ${t.spentShareOfRevenue ?? "n/a"}`,
    );
    out.push(...rangeSummary(r.years));
    const range = t.programShareRange;
    if (range)
      out.push(
        `Program share of expenses by year: lowest ${range.lowest} (FY ${range.lowestYear}), highest ${range.highest} (FY ${range.highestYear})`,
      );
    const allYears = r.years.map((y) => y.fiscalYear);
    const withYears = (entries: [string, CategoryTotal][]) =>
      entries.map(([k, v]) => `${k}: ${usd(v.amount)} (${coveredYears(v.years, allYears)})`);
    const byField = withYears(Object.entries(t.byField)).join("; ");
    out.push(
      `Program spending by certain field: ${byField || "none"}; not broken down by field: ${usd(t.notByField)}. ` +
        "A category total covers only the years in parentheses next to it: it is not a total for the whole range.",
    );
    const byCat = withYears(Object.entries(t.byPrintedCategory)).join("; ");
    if (byCat) out.push(`Program spending by printed category: ${byCat}`);
    out.push("");
    for (const y of r.years) out.push(formatYear(y, detailed));
    if (!detailed) {
      out.push(
        "\n(Line-by-line revenue/expense items omitted for brevity; call get_financials with detail='lines' for a smaller year range if needed.)",
      );
    }
  }
  if (r.missingYears.length) {
    out.push(`\nMISSING YEARS (no financial statement in reports): ${r.missingYears.join(", ")}`);
  }
  out.push(`\nNotes:\n${r.notes.map((n) => `- ${n}`).join("\n")}`);
  return out.join("\n");
}

function formatFigure(f: FigureItem): string {
  const flags = [
    f.kind === "goal" ? "GOAL: a fundraising target, not money raised" : f.kind,
    f.approximate ? `APPROX: ${f.approximate}` : null,
    f.cumulative ? `CUMULATIVE: ${f.cumulative}` : null,
    f.whoseMoney ?? null,
    f.places ? `places: ${f.places}` : null,
    f.regions ? `regions: ${f.regions}` : null,
    f.programs ? `programs: ${f.programs}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
  const head = `- ${f.cite} ${fmtVal(f.value, f.unit)} (${flags})\n  ${f.description}\n  Quote: "${f.quote}"`;
  if (!f.similarFiguresInOtherReports?.length) return head;
  const sim = f.similarFiguresInOtherReports
    .map((s) => `    Other report ${s.cite}: ${fmtVal(s.value, f.unit)} — "${s.quote}"`)
    .join("\n");
  return `${head}\n${sim}`;
}

export function formatFigures(r: FindFiguresResult): string {
  if (!r.items.length) return r.hint ?? "No matching figures found in the reports.";
  const lines = [
    `FIGURES MENTIONED IN REPORTS (${r.items.length} results — mentioned amounts, NOT a complete accounting total):`,
    ...r.items.map(formatFigure),
  ];
  if (r.hint) lines.push(`\nNote: ${r.hint}`);
  return lines.join("\n");
}

export function formatSearch(r: SearchReportsResult): string {
  if (!r.items.length) return r.hint ?? "No matching passages found in the reports.";
  const lines = r.items.map(
    (p, i) =>
      `Passage ${i + 1} — ${p.cite}${p.places ? ` (places: ${p.places})` : ""}\nSummary: ${p.pageSummary}\n${p.text}`,
  );
  if (r.hint) lines.push(`Note: ${r.hint}`);
  return lines.join("\n\n---\n\n");
}

export function formatPage(r: PageResult): string {
  if (!r.found) return `No text found for [${r.reportYear} annual report, p. ${r.page}].`;
  const out = [
    `FULL PAGE ${r.cite}`,
    r.summary ? `Summary: ${r.summary}` : null,
    r.places ? `Places: ${r.places}` : null,
    r.projects ? `Projects: ${r.projects}` : null,
    "",
    r.text,
  ].filter((x): x is string => x !== null);
  if (r.figures.length) {
    out.push("", "Figures extracted on this page:", ...r.figures.map(formatFigure));
  }
  return out.join("\n");
}

export function formatCoverage(c: CoverageResult): string {
  const byRegion = Object.entries(c.figuresByRegion)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
  const byProgram = Object.entries(c.figuresByProgram)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
  return [
    `Reports loaded: ${c.reports.join(", ")}`,
    `Financial statement years: ${c.financialStatementYears.join(", ")}`,
    `Figures by region: ${byRegion}`,
    `Figures by program: ${byProgram}`,
    `Common figure units: ${c.units.join(", ")}`,
    `Most mentioned places: ${c.mostMentionedPlaces.join(", ")}`,
  ].join("\n");
}

export type CalcInput = {
  operation: "sum" | "difference" | "ratio" | "percent_of" | "percent_change" | "average";
  values: number[];
  unit?: "USD" | "count";
  label?: string;
};

export function runCalculation({ operation, values, unit = "count", label }: CalcInput): string {
  if (!values.length) return "Error: provide at least one number in `values`.";
  const fmt = (n: number) =>
    unit === "USD"
      ? usd(Math.round(n * 100) / 100)
      : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const prefix = label ? `${label}: ` : "";
  const [a = 0, b = 0] = values;
  switch (operation) {
    case "sum": {
      const total = values.reduce((s, v) => s + v, 0);
      return `${prefix}${fmt(total)} (sum of ${values.map(fmt).join(" + ")})`;
    }
    case "average": {
      const avg = values.reduce((s, v) => s + v, 0) / values.length;
      return `${prefix}${fmt(avg)} (average of ${values.length} values)`;
    }
    case "difference": {
      const diff = a - b;
      return `${prefix}${fmt(diff)} (${fmt(a)} − ${fmt(b)})`;
    }
    case "ratio": {
      if (b === 0) return "Error: cannot divide by zero.";
      return `${prefix}${(a / b).toFixed(2)}x (${fmt(a)} ÷ ${fmt(b)})`;
    }
    case "percent_of": {
      if (b === 0) return "Error: cannot divide by zero.";
      return `${prefix}${((a / b) * 100).toFixed(1)}% (${fmt(a)} ÷ ${fmt(b)})`;
    }
    case "percent_change": {
      if (a === 0) return "Error: cannot compute percent change from zero.";
      const delta = b - a;
      const pctChange = ((delta / Math.abs(a)) * 100).toFixed(1);
      return `${prefix}${pctChange}% (change of ${fmt(delta)}, from ${fmt(a)} to ${fmt(b)})`;
    }
  }
}
