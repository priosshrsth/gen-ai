import { tool, type ToolRuntime } from "langchain";
import { z } from "zod";

import { getFinancials } from "./reports-financials.service";
import {
  formatCoverage,
  formatFigures,
  formatFinancials,
  formatPage,
  formatSearch,
  runCalculation,
} from "./reports.format";
import { findFigures, getCoverage, getPage, searchReports } from "./reports.service";
import { buildChart, chartRequestSchema, chartSummary, NoChartData } from "./reports-charts";
import { headlineFigures } from "./reports-headlines.service";
import { PROGRAM_IDS, REGION_IDS } from "./reports.taxonomy";

// Tools over the TPWF annual reports. Thin adapters over reports.service.ts and
// reports-financials.service.ts: SQL handles lookups and totals, reports.format.ts shapes outputs
// as compact qualifier-adjacent text so local models don't lose caveats in verbose JSON.

const years = {
  fromYear: z
    .number()
    .int()
    .min(1991)
    .max(2100)
    .optional()
    .describe("First year to include (e.g. 2020)"),
  toYear: z
    .number()
    .int()
    .min(1991)
    .max(2100)
    .optional()
    .describe("Last year to include (e.g. 2025)"),
};

const regions = z
  .array(z.enum(REGION_IDS))
  .optional()
  .describe("Only these regions (see the region list). Leave empty for all of Texas.");
const programs = z
  .array(z.enum(PROGRAM_IDS))
  .optional()
  .describe('Only these program areas, i.e. "fields" (see the program list). Leave empty for all.');

const failure = (what: string, error: unknown) =>
  `Could not ${what} (${error instanceof Error ? error.message : String(error)}). Tell the user the report database is unavailable right now.`;

export const getFinancialsTool = tool(
  async ({ fromYear, toYear, detail }) => {
    try {
      const [statements, headlines] = await Promise.all([
        getFinancials(fromYear, toYear),
        headlineFigures(fromYear, toYear),
      ]);
      const table = formatFinancials(statements, detail);
      if (!headlines.items.length) return table;
      return (
        `${table}\n\n---\nTotals the reports state in their own words (not statement lines; ` +
        `"TPWF invested" there is the reports' wording, and a multi-year one covers the years shown):\n` +
        formatFigures(headlines)
      );
    } catch (error) {
      return failure("read the financial statements", error);
    }
  },
  {
    name: "get_financials",
    description:
      "Exact figures from the condensed (unaudited) financial statements printed in TPWF's annual reports, per year: " +
      "revenue, contributions, expenses, program & support shares, year-over-year changes, net assets, range totals, " +
      "and spending by printed category. Use for any question about how much was raised, received, spent, used, or " +
      "fundraising/admin shares. Defaults to concise summaries for ranges over 3 years (use detail='lines' for line-by-line " +
      "contribution sources or program items).",
    schema: z.object({
      ...years,
      detail: z
        .enum(["summary", "lines"])
        .optional()
        .describe(
          "'summary' for yearly totals & shares (default for >3 years); 'lines' for full contribution and expense line items.",
        ),
    }),
  },
);

// What the reports can't answer for a region. The teacher model said this unprompted ("they don't
// give a regional total"); the 9B model didn't, so the tool says it (data/tpwf/eval/NOTES.md).
const regionLimits = (regions: readonly string[] | undefined) =>
  regions?.length
    ? "\n\nWHAT THE REPORTS DON'T SAY (tell the user): they give no total of what TPWF spent or invested " +
      "per region (the financial statements are organization-wide), and they don't list everything TPWF did " +
      "in a region. These are individual mentions. Where a figure's note says the report doesn't say the money " +
      "went through TPWF, say that too. These limits are about the reports as a whole: give no citation for them."
    : "";

export const findFiguresTool = tool(
  async (input, runtime: ToolRuntime) => {
    try {
      return formatFigures(await findFigures(input, runtime.signal)) + regionLimits(input.regions);
    } catch (error) {
      return failure("search the report figures", error);
    }
  },
  {
    name: "find_figures",
    description:
      "Find numbers stated in report stories: money raised/invested for a project or place, and impact counts " +
      "(acres conserved, fish stocked, people reached…). Uses hybrid keyword + semantic search. Always respect " +
      "inline flags: CUMULATIVE (multi-year total, never state as one year), APPROX ('at least/about'), " +
      "NOT TPWF money (never present as TPWF's), and 'Other report' lines (mention when reports differ). " +
      "These are mentioned amounts, not a complete ledger: never sum them as an accounting total.",
    schema: z.object({
      query: z
        .string()
        .optional()
        .describe("What the figure is about, e.g. 'oyster reef restoration funding'"),
      regions,
      programs,
      place: z
        .string()
        .optional()
        .describe("Specific place or project name, e.g. 'Palo Duro Canyon' or 'Powderhorn Ranch'"),
      unit: z
        .string()
        .optional()
        .describe("Optional unit filter: 'USD' for money, or e.g. 'acres'. Omit if unsure."),
      ...years,
      limit: z.number().int().min(1).max(25).default(12),
    }),
  },
);

const SEARCH_FIGURES = 5;

export const searchReportsTool = tool(
  async (input, runtime: ToolRuntime) => {
    try {
      // The top matching figures come along: a small model often makes one search and stops,
      // and the figures carry the numbers and their flags (cumulative, whose money).
      const { limit: _limit, ...filters } = input;
      const [passages, figures] = await Promise.all([
        searchReports(input, runtime.signal),
        findFigures({ ...filters, limit: SEARCH_FIGURES }, runtime.signal),
      ]);
      const found = figures.items.length
        ? `${formatSearch(passages)}\n\n---\n\n${formatFigures(figures)}`
        : formatSearch(passages);
      return found + regionLimits(input.regions);
    } catch (error) {
      return failure("search the reports", error);
    }
  },
  {
    name: "search_reports",
    description:
      "Hybrid keyword + semantic search over the full text of TPWF's annual reports. Returns relevant passages " +
      "with report year and page citations, plus the top matching figures. Use for what happened, impact, " +
      "partners, and reasons. Search again " +
      "with broader filters or different keywords if results are empty or thin.",
    schema: z.object({
      query: z
        .string()
        .describe("What to look for, in plain words, e.g. 'desert bighorn sheep restoration'"),
      regions,
      programs,
      place: z
        .string()
        .optional()
        .describe("Optional place or project name to match exactly, e.g. 'Powderhorn Ranch'"),
      ...years,
      limit: z.number().int().min(1).max(10).default(6),
    }),
  },
);

export const getPageTool = tool(
  async ({ year, page }) => {
    try {
      return formatPage(await getPage(year, page));
    } catch (error) {
      return failure("read that report page", error);
    }
  },
  {
    name: "get_page",
    description:
      "Read the complete text and extracted figures of one specific report page. Use this whenever a quote or " +
      "passage is cut off or ambiguous (e.g. to verify which program, year, or partner a fact belongs to before citing it).",
    schema: z.object({
      year: z.number().int().min(2012).max(2025).describe("Annual report year, e.g. 2022"),
      page: z.number().int().min(1).max(100).describe("1-based PDF page number, e.g. 6"),
    }),
  },
);

export const calculateTool = tool((input) => runCalculation(input), {
  name: "calculate",
  description:
    "Exact arithmetic over numbers already returned by other tools (sum, difference, ratio, percent_of, " +
    "percent_change, average). Call this instead of doing mental math so every derived figure is verified. " +
    "For difference: values[0] - values[1]. For ratio/percent_of: values[0] / values[1]. " +
    "For percent_change: from values[0] (old) to values[1] (new).",
  schema: z.object({
    operation: z.enum(["sum", "difference", "ratio", "percent_of", "percent_change", "average"]),
    values: z
      .array(z.number())
      .min(1)
      .describe("Exact numbers copied from prior tool results (no commas or $ signs)"),
    unit: z.enum(["USD", "count"]).default("count"),
    label: z
      .string()
      .optional()
      .describe("Short label for what is being calculated, e.g. 'Foundations vs Individuals 2025'"),
  }),
});

export const reportCoverageTool = tool(
  async () => {
    try {
      return formatCoverage(await getCoverage());
    } catch (error) {
      return failure("read what's loaded", error);
    }
  },
  {
    name: "report_coverage",
    description:
      "What data is available: loaded report years, financial statement years, figure counts by region/program, " +
      "common units, and most mentioned places. Use when asked what is covered or to check coverage before saying no.",
    schema: z.object({}),
  },
);

export const showChartTool = tool(
  async (input) => {
    try {
      return chartSummary(await buildChart(input));
    } catch (error) {
      if (error instanceof NoChartData)
        return `NO CHART: ${error.message} Tell the user plainly that the reports don't have this, and don't show or describe any other chart in its place.`;
      return failure("build the chart", error);
    }
  },
  {
    name: "show_chart",
    description:
      "Shows the user a chart with a table view, built from the report data (you don't supply numbers). " +
      "Use it whenever the user asks for a chart or graph, and when the answer covers several years, " +
      "compares years, or breaks one year's contributions or expenses down (style 'pie' for a pie/sector " +
      "chart). For anything that isn't a financial-statement line (trees planted, money for a park or " +
      "program, acres), use kind 'topic_figures' with the topic. Returns the plotted values with citations " +
      "to quote, or NO CHART when the reports don't have it.",
    schema: chartRequestSchema,
  },
);

export const reportTools = [
  getFinancialsTool,
  showChartTool,
  findFiguresTool,
  searchReportsTool,
  getPageTool,
  calculateTool,
  reportCoverageTool,
];
