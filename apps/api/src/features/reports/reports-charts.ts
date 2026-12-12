import {
  METRICS,
  NoChartData,
  PIE_MAX,
  type Chart,
  type ChartRequest,
  type Metric,
} from "./reports-charts.model";
import { topicFigures } from "./reports-charts.topic";

export {
  chartRequestSchema,
  NoChartData,
  type Chart,
  type ChartRequest,
} from "./reports-charts.model";
import { headlineFigures } from "./reports-headlines.service";
import { getFinancials, type YearFinancials } from "./reports-financials.service";

// Charts for the web app. The model only says WHAT to show (show_chart's input); the numbers
// come from the database here, with each value's citation, so a chart can't carry a number the
// model typed. The chart reaches the browser as an OpenUI Lang program (rendered by
// @openuidev/react-lang) built by toOpenUI below, never written by the model.

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const UNAUDITED =
  "From TPWF's condensed, unaudited financial statements as printed in its annual reports.";

function metricValue(y: YearFinancials, m: Metric): number | null {
  switch (m) {
    case "revenue":
      return y.revenue.total;
    case "contributions":
      return y.revenue.contributions;
    case "investment_income":
      return y.revenue.lines.find((l) => /investment/i.test(l.label))?.amount ?? null;
    case "expenses":
      return y.expenses.total;
    case "program":
      return y.expenses.program;
    case "support":
      return y.expenses.support;
    case "net_assets":
      return y.netAssetsEnd;
    case "total_assets":
      return y.balanceSheet.totalAssets;
    case "cash_and_investments":
      return y.balanceSheet.cashAndInvestments;
  }
}

// Balance-sheet figures are printed on their own page in some reports.
const BALANCE_SHEET: Metric[] = ["total_assets", "cash_and_investments"];

/** The page that prints a year's value for this metric. */
const metricCite = (y: YearFinancials, m: Metric) =>
  BALANCE_SHEET.includes(m)
    ? (y.balanceSheet.cite ?? y.cite)
    : m === "net_assets"
      ? (y.netAssetsEndCite ?? y.cite)
      : y.cite;

/** Where a year's values for these metrics are printed: each page once. */
const metricsCite = (y: YearFinancials, metrics: Metric[]) =>
  [...new Set(metrics.map((m) => metricCite(y, m)))].join(" ");

const yearRange = (r: ChartRequest) => {
  const to = r.toYear ?? r.year ?? 2025;
  // No range asked for: every year with a statement (FY 2013 is the first).
  return { from: r.fromYear ?? 2013, to };
};
const missingNote = (missing: number[]) =>
  missing.length ? ` No statement for ${missing.join(", ")}.` : "";

async function trend(r: ChartRequest): Promise<Chart> {
  const metrics = r.metrics?.length ? r.metrics : (["revenue", "expenses"] as Metric[]);
  const { from, to } = yearRange(r);
  const { years, missingYears } = await getFinancials(from, to);
  return {
    title: `${metrics.map((m) => METRICS[m]).join(" and ")}, FY ${from}–${to}`,
    form: metrics.length > 1 ? "bar" : "line",
    unit: "USD",
    labels: years.map((y) => `FY ${y.fiscalYear}`),
    series: metrics.map((m) => ({ name: METRICS[m], values: years.map((y) => metricValue(y, m)) })),
    table: years.map((y) => ({
      label: `FY ${y.fiscalYear}`,
      values: metrics.map((m) => {
        const v = metricValue(y, m);
        return v === null ? "not printed" : usd(v);
      }),
      cite: metricsCite(y, metrics),
    })),
    caveat: `${UNAUDITED}${missingNote(missingYears)}`,
  };
}

async function programShare(r: ChartRequest): Promise<Chart> {
  const { from, to } = yearRange(r);
  const { years, missingYears } = await getFinancials(from, to);
  const share = (y: YearFinancials) =>
    y.expenses.programShare ? Number.parseFloat(y.expenses.programShare) : null;
  return {
    title: `Share of expenses spent on programs, FY ${from}–${to}`,
    form: "line",
    unit: "percent",
    labels: years.map((y) => `FY ${y.fiscalYear}`),
    series: [{ name: "Program share (%)", values: years.map(share) }],
    table: years.map((y) => ({
      label: `FY ${y.fiscalYear}`,
      values: [y.expenses.programShare ?? "not printed"],
      cite: y.cite,
    })),
    caveat: `Program spending ÷ total expenses, computed from the printed lines. ${UNAUDITED}${missingNote(missingYears)}`,
  };
}

async function yearLines(
  r: ChartRequest,
  which: "contribution_sources" | "expense_breakdown",
): Promise<Chart> {
  const year = r.year ?? r.toYear ?? 2025;
  const { years } = await getFinancials(year, year);
  const y = years[0];
  if (!y) throw new NoChartData(`The reports have no financial statement for FY ${year}.`);
  const lines =
    which === "contribution_sources"
      ? y.revenue.lines.filter((l) => l.shareOfContributions !== undefined)
      : y.expenses.lines.map((l) => ({ ...l, label: `${l.label} (${l.group})` }));
  if (!lines.length) throw new NoChartData(`FY ${year}'s statement doesn't break this down.`);
  const pie = r.style === "pie" && lines.length <= PIE_MAX && lines.every((l) => l.amount > 0);
  return {
    title:
      which === "contribution_sources"
        ? `Contributions by source, FY ${year}`
        : `Expenses by printed line, FY ${year}`,
    form: pie ? "pie" : "lines",
    unit: "USD",
    labels: lines.map((l) => l.label),
    series: [{ name: "Amount", values: lines.map((l) => l.amount) }],
    table: lines.map((l) => ({ label: l.label, values: [usd(l.amount)], cite: y.cite })),
    caveat: `The statement's own line labels.${r.style === "pie" && !pie ? " Shown as bars: a pie needs 6 or fewer positive lines." : ""} ${UNAUDITED}`,
  };
}

async function cumulativeInvestment(): Promise<Chart> {
  const { items } = await headlineFigures(1991, 2025, undefined, 60);
  // One value per "through" year: the reports' own cumulative "since 1991" totals.
  const byYear = new Map<number, (typeof items)[number]>();
  for (const i of items) {
    if (
      !i.cumulative ||
      i.unit !== "USD" ||
      !/since 1991|since its founding|quarter[- ]century/i.test(
        `${i.description} ${i.whoseMoney ?? ""}`,
      )
    )
      continue;
    // "multi-year 1991–2017"; without a printed range, the report's own year.
    const through = Number(/–(\d{4})/.exec(i.cumulative)?.[1] ?? /\[(\d{4})/.exec(i.cite)?.[1]);
    if (!Number.isFinite(through)) continue;
    const prev = byYear.get(through);
    if (!prev || i.value > prev.value) byYear.set(through, i);
  }
  const points = [...byYear].toSorted(([a], [b]) => a - b);
  if (!points.length) throw new NoChartData("The reports state no cumulative totals.");
  return {
    title: "TPWF's reported cumulative investment since 1991",
    form: "bar",
    unit: "USD",
    labels: points.map(([y]) => `through ${y}`),
    series: [{ name: "Invested since 1991", values: points.map(([, i]) => i.value) }],
    table: points.map(([y, i]) => ({
      label: `through ${y}`,
      values: [`${i.approximate ? "more than " : ""}${usd(i.value)}`],
      cite: i.cite,
    })),
    caveat:
      'Round totals the reports state in their own words ("more than …"), not statement lines. ' +
      "Years without such a statement are left out.",
  };
}

export async function buildChart(r: ChartRequest): Promise<Chart> {
  switch (r.kind) {
    case "trend":
      return trend(r);
    case "program_share":
      return programShare(r);
    case "contribution_sources":
    case "expense_breakdown":
      return yearLines(r, r.kind);
    case "cumulative_investment":
      return cumulativeInvestment();
    case "topic_figures":
      return topicFigures(r);
  }
}

/** What the model gets back: the plotted values with citations, so it can quote them. */
export function chartSummary(c: Chart): string {
  const head = c.table[0] ? "" : "No data.";
  const names = c.series.map((s) => s.name).join(" | ");
  return [
    `CHART SHOWN TO THE USER (chart + table, built from the report data): ${c.title}`,
    head,
    `Columns: ${names}`,
    ...c.table.map((r) => `- ${r.label}: ${r.values.join(" | ")} ${r.cite}`),
    `Caveat shown: ${c.caveat}`,
    "Don't redraw or list every value again; refer to the chart and give the key points with citations.",
  ]
    .filter(Boolean)
    .join("\n");
}

// ---- OpenUI Lang ----

const str = (s: string) => JSON.stringify(s);
/** Chart values in millions (readable axes); percents as they are. Exact values are in the table. */
const scaled = (c: Chart, v: number | null) =>
  v === null ? "null" : c.unit === "USD" ? String(Math.round(v / 10_000) / 100) : String(v);
const axisLabel = (c: Chart) =>
  c.unit === "USD" ? "US$ millions" : c.unit === "percent" ? "% of expenses" : c.unit;

/** How many colors the chart uses: one per series, or one per slice for a pie. */
export const colorCount = (c: Chart) => (c.form === "pie" ? c.labels.length : c.series.length);

export function toOpenUI(c: Chart): string {
  const unitLabel = axisLabel(c);
  const series = c.series.map(
    (s, i) =>
      `s${i} = Series(${str(c.unit === "USD" ? `${s.name} ($M)` : s.name)}, [${s.values.map((v) => scaled(c, v)).join(", ")}])`,
  );
  const labels = `[${c.labels.map(str).join(", ")}]`;
  const seriesRefs = `[${c.series.map((_, i) => `s${i}`).join(", ")}]`;
  const pieValues = `[${(c.series[0]?.values ?? []).map((v) => scaled(c, v)).join(", ")}]`;
  const chart =
    c.form === "pie"
      ? `chart = PieChart(${labels}, ${pieValues}, "pie")`
      : c.form === "line"
        ? `chart = LineChart(${labels}, ${seriesRefs}, "linear", "Fiscal year", ${str(unitLabel)})`
        : c.form === "bar"
          ? `chart = BarChart(${labels}, ${seriesRefs}, "grouped", "", ${str(unitLabel)})`
          : // one year's statement lines; vertical, so no row is hidden (OpenUI's horizontal bars scroll)
            `chart = BarChart(${labels}, ${seriesRefs}, "grouped", "", ${str(unitLabel)}, 320)`;
  const cols = [
    `Col(${str(c.labelHeader ?? (c.form === "lines" || c.form === "pie" ? "Line" : "Year"))}, [${c.table.map((r) => str(r.label)).join(", ")}])`,
    ...c.series.map(
      (s, i) => `Col(${str(s.name)}, [${c.table.map((r) => str(r.values[i] ?? "")).join(", ")}])`,
    ),
    ...(c.noteHeader
      ? [`Col(${str(c.noteHeader)}, [${c.table.map((r) => str(r.note ?? "")).join(", ")}])`]
      : []),
    `Col("Source", [${c.table.map((r) => str(r.cite.replace(/\]\s*\[/g, "; ").replace(/^\[|\]$/g, ""))).join(", ")}])`,
  ];
  return [
    `root = Stack([card])`,
    `card = Card([header, tabs, note])`,
    `header = CardHeader(${str(c.title)})`,
    `tabs = Tabs([TabItem("chart", "Chart", [chart]), TabItem("table", "Table", [tbl])])`,
    ...(c.form === "pie" ? [] : series),
    chart,
    `tbl = Table([${cols.join(", ")}])`,
    `note = TextContent(${str(c.caveat)}, "small")`,
  ].join("\n");
}
