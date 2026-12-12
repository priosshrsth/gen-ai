import { sql } from "#src/lib/db";
import {
  activityPage,
  balanceSheetCite,
  netAssetsEndCite,
  type LineRow,
} from "./reports-financials.lines";

// The financial statements loaded by scripts/reports/ingest.ts, shaped for the get_financials
// tool. Every total and percentage an answer might need is computed here, so the model only copies.

export type YearFinancials = {
  fiscalYear: number;
  cite: string; // "[2025 annual report, p. 12]": copied verbatim into answers
  unaudited: true; // all statements in TPWF annual reports are condensed/unaudited
  revenue: {
    total: number | null;
    contributions: number | null;
    lines: { label: string; amount: number; shareOfContributions?: string }[];
  };
  expenses: {
    total: number | null;
    program: number | null;
    support: number | null;
    programShare: string | null; // program ÷ total expenses
    supportShare: string | null; // support ÷ total expenses
    lines: { label: string; group: "program" | "support"; field?: string; amount: number }[];
  };
  netChange: number | null;
  netAssetsEnd: number | null;
  // Where ending net assets are printed, when it isn't the activities page (older reports print
  // only the change there; the balance is on the balance sheet).
  netAssetsEndCite?: string;
  // Changes to net assets outside revenue and expenses, e.g. a property given away
  // ("Conveyed Powderhorn Ranch WMA to TPWD, net effect": -33,538,378 in 2018).
  otherChanges: { label: string; amount: number }[];
  balanceSheet: {
    totalAssets: number | null;
    totalLiabilities: number | null;
    cashAndInvestments: number | null;
    // Where the balance sheet is printed, when that's not the statement of activities' page.
    cite?: string;
  };
  yoy?: {
    prevYear: number;
    revenueDelta: number | null;
    revenueChangePct: string | null;
    expensesDelta: number | null;
    expensesChangePct: string | null;
  };
  restated?: string[]; // another report printed different numbers for this year (both are named)
};

export type CategoryTotal = { amount: number; years: number[] };

export type FinancialsResult = {
  years: YearFinancials[];
  missingYears: number[];
  totals: {
    years: string; // "2014–2018 (5 years)"
    revenue: number;
    contributions: number;
    expenses: number;
    programSpending: number;
    supportSpending: number;
    programShareOfExpenses: string | null; // program ÷ expenses over the range
    // The lowest and highest single-year program share, so "at least X% every year" is copied.
    programShareRange: {
      lowest: string;
      lowestYear: number;
      highest: string;
      highestYear: number;
    } | null;
    supportShareOfExpenses: string | null; // support ÷ expenses over the range
    spentShareOfRevenue: string | null; // expenses ÷ revenue over the range
    // Program lines summed by printed label / by certain field (PROGRAM_LINE_AREAS), each with the
    // fiscal years it actually covers: a category printed in one year is not a total for the range.
    byPrintedCategory: Record<string, CategoryTotal>;
    byField: Record<string, CategoryTotal>;
    notByField: number; // program spending whose field the statements don't say
  };
  notes: string[];
};

const pct = (part: number, whole: number) =>
  whole ? `${((part / whole) * 100).toFixed(1)}%` : null;

const changePct = (current: number | null, prev: number | null) =>
  current !== null && prev !== null && prev !== 0
    ? `${(((current - prev) / Math.abs(prev)) * 100).toFixed(1)}%`
    : null;

function yearFinancials(fiscalYear: number, lines: LineRow[], first: LineRow): YearFinancials {
  const citeOf = (page: number) => `[${first.report_year} annual report, p. ${page}]`;
  const val = (kind: string) => {
    const line = lines.find((l) => l.kind === kind);
    return line ? Number(line.amount) : null;
  };
  const sumKind = (kind: string) => {
    const items = lines.filter((l) => l.kind === kind);
    return items.length ? items.reduce((s, l) => s + Number(l.amount), 0) : null;
  };
  const contributions = val("contributions_total") ?? sumKind("contribution_item");
  const expenseTotal = val("expense_total");
  const program = val("program_total") ?? sumKind("program_item");
  const support = val("support_total") ?? sumKind("support_item");
  return {
    fiscalYear,
    cite: citeOf(activityPage(lines) ?? first.page),
    unaudited: true,
    revenue: {
      total: val("revenue_total"),
      contributions,
      lines: lines
        .filter((l) => l.kind === "contribution_item" || l.kind === "revenue_item")
        .map((l) => {
          const amount = Number(l.amount);
          const share =
            l.kind === "contribution_item" && contributions ? pct(amount, contributions) : null;
          return share
            ? { label: l.label, amount, shareOfContributions: share }
            : { label: l.label, amount };
        }),
    },
    expenses: {
      total: expenseTotal,
      program,
      support,
      programShare: program !== null && expenseTotal ? pct(program, expenseTotal) : null,
      supportShare: support !== null && expenseTotal ? pct(support, expenseTotal) : null,
      lines: lines
        .filter((l) => l.kind === "program_item" || l.kind === "support_item")
        .map((l) => ({
          label: l.label,
          group: l.kind === "program_item" ? ("program" as const) : ("support" as const),
          field: l.program ?? undefined, // set only where the field is certain
          amount: Number(l.amount),
        })),
    },
    netChange: val("net_change"),
    netAssetsEnd: val("net_assets_end"),
    ...netAssetsEndCite(lines, activityPage(lines) ?? first.page, citeOf),
    otherChanges: lines
      .filter((l) => l.kind === "other" && !BALANCE_SHEET_LABEL.test(l.label))
      .map((l) => ({ label: l.label, amount: Number(l.amount) })),
    balanceSheet: {
      totalAssets: val("assets_total"),
      totalLiabilities: val("liabilities_total"),
      cashAndInvestments: (() => {
        const cash = lines.find((l) => l.kind === "other" && /^cash/i.test(l.label));
        return cash ? Number(cash.amount) : null;
      })(),
      ...balanceSheetCite(lines, activityPage(lines) ?? first.page, citeOf),
    },
  };
}

// "other" lines that belong to the balance sheet (not changes in net assets).
const BALANCE_SHEET_LABEL =
  /asset|liabilit|payable|receivable|cash|restrict|held for others|investments/i;

function shareRange(years: YearFinancials[]): FinancialsResult["totals"]["programShareRange"] {
  const shares = years
    .filter((y) => y.expenses.programShare !== null)
    .map((y) => ({
      year: y.fiscalYear,
      share: y.expenses.programShare ?? "",
      value: parseFloat(y.expenses.programShare ?? ""),
    }));
  if (shares.length < 2) return null;
  const sorted = [...shares].sort((a, b) => a.value - b.value);
  const [low] = sorted;
  const high = sorted.at(-1);
  if (!low || !high) return null;
  return { lowest: low.share, lowestYear: low.year, highest: high.share, highestYear: high.year };
}

function attachYoy(years: YearFinancials[]): YearFinancials[] {
  const byYear = new Map(years.map((y) => [y.fiscalYear, y]));
  return years.map((y) => {
    const prev = byYear.get(y.fiscalYear - 1);
    if (!prev) return y;
    const revDelta =
      y.revenue.total !== null && prev.revenue.total !== null
        ? y.revenue.total - prev.revenue.total
        : null;
    const expDelta =
      y.expenses.total !== null && prev.expenses.total !== null
        ? y.expenses.total - prev.expenses.total
        : null;
    return {
      ...y,
      yoy: {
        prevYear: prev.fiscalYear,
        revenueDelta: revDelta,
        revenueChangePct: changePct(y.revenue.total, prev.revenue.total),
        expensesDelta: expDelta,
        expensesChangePct: changePct(y.expenses.total, prev.expenses.total),
      },
    };
  });
}

function rangeTotals(years: YearFinancials[]): FinancialsResult["totals"] {
  const revenue = years.reduce((s, y) => s + (y.revenue.total ?? 0), 0);
  const expenses = years.reduce((s, y) => s + (y.expenses.total ?? 0), 0);
  const byPrintedCategory: Record<string, CategoryTotal> = {};
  const byField: Record<string, CategoryTotal> = {};
  const add = (into: Record<string, CategoryTotal>, key: string, amount: number, year: number) => {
    const t = (into[key] ??= { amount: 0, years: [] });
    t.amount += amount;
    if (!t.years.includes(year)) t.years.push(year);
  };
  let notByField = 0;
  for (const y of years) {
    for (const l of y.expenses.lines) {
      if (l.group !== "program") continue;
      add(byPrintedCategory, l.label, l.amount, y.fiscalYear);
      if (l.field) add(byField, l.field, l.amount, y.fiscalYear);
      else notByField += l.amount;
    }
  }
  const programSpending = years.reduce((s, y) => s + (y.expenses.program ?? 0), 0);
  const supportSpending = years.reduce((s, y) => s + (y.expenses.support ?? 0), 0);
  const first = years[0]?.fiscalYear;
  const last = years.at(-1)?.fiscalYear;
  return {
    years:
      first === undefined ? "none" : `${first}–${last} (${years.length} years with statements)`,
    revenue,
    contributions: years.reduce((s, y) => s + (y.revenue.contributions ?? 0), 0),
    expenses,
    programSpending,
    supportSpending,
    programShareOfExpenses: pct(programSpending, expenses),
    programShareRange: shareRange(years),
    supportShareOfExpenses: pct(supportSpending, expenses),
    spentShareOfRevenue: pct(expenses, revenue),
    byPrintedCategory,
    byField,
    notByField,
  };
}

const FINANCIAL_NOTES = [
  "These are the condensed, UNAUDITED statements printed in the annual reports. Say so when you quote them.",
  "Revenue includes investment income, which can be negative in a bad market year; contributions are the money donated.",
  "Expenses are what TPWF spent in the year. Money raised for multi-year projects is often spent in later years, so one year's spending can exceed its revenue.",
  "Program spending is NOT broken down by field (region or topic) in most years. The printed categories are: 2013–2018 'Grants' and 'Direct Project Cost and Scholarships' (kinds of spending); 2019–2024 'Conserve', 'Engage', 'Lead', 'Steward' (TPWF's own pillars, not defined in the reports); 2025 'Conservation', 'Stewards', 'Gear Up' (Gear Up for Game Wardens), 'Outreach & Education'. A line has a field only where it is certain. Never assign a field to the other categories.",
  "When a year is 'restated', a later report printed different numbers for some totals (the note names both). The figures here are from the report the year's cite names. Mention the restatement and give both figures for any restated total you quote.",
  "All totals, averages, surpluses/deficits and percentages you may need are computed in `totals` and per year. Copy them; don't calculate your own. Cite each year with its `cite` string.",
  "The reports print no audited statements; each says audited financial information is available on request ('For the most recent audited financial information … please contact TPWF'). Point users to TPWF for audited figures.",
];

export async function getFinancials(fromYear?: number, toYear?: number): Promise<FinancialsResult> {
  const from_ = fromYear ?? 0;
  const to_ = toYear ?? 9999;
  const [rows, restatedRows] = await Promise.all([
    sql<LineRow[]>`
      select fiscal_year, report_year, page, unaudited, kind, label, amount::text as amount, program
      from report_financial_lines
      where fiscal_year between ${from_} and ${to_}
      order by fiscal_year, position`,
    sql<{ fiscal_year: number; note: string }[]>`
      select fiscal_year, note from report_financial_notes where fiscal_year between ${from_} and ${to_}`,
  ]);
  const restated = Map.groupBy(restatedRows, (r) => r.fiscal_year);

  const years: YearFinancials[] = [];
  for (const [fiscalYear, lines] of Map.groupBy(rows, (r) => r.fiscal_year)) {
    const [first] = lines;
    if (!first) continue;
    const year = yearFinancials(fiscalYear, lines, first);
    const notes = restated.get(fiscalYear)?.map((r) => r.note);
    years.push(notes ? { ...year, restated: notes } : year);
  }

  const withYoy = attachYoy(years);
  const missingYears = gaps(withYoy, fromYear, toYear);

  const notes = [...FINANCIAL_NOTES];
  if (missingYears.length)
    notes.push(
      `No financial statement exists in the reports for: ${missingYears.join(", ")}. Say so; don't estimate.`,
    );
  return { years: withYoy, missingYears, totals: rangeTotals(withYoy), notes };
}

/** Years without a statement inside the requested range (or inside what's loaded, if none given). */
function gaps(years: YearFinancials[], fromYear?: number, toYear?: number): number[] {
  const loaded = new Set(years.map((y) => y.fiscalYear));
  const missing: number[] = [];
  const from = fromYear ?? years[0]?.fiscalYear ?? 0;
  const to = toYear ?? years.at(-1)?.fiscalYear ?? -1;
  for (let y = from; y <= to; y++) if (!loaded.has(y)) missing.push(y);
  return missing;
}
