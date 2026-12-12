import { z } from "zod";

// What show_chart accepts and what a built chart holds (reports-charts.ts builds them).

export const METRICS = {
  revenue: "Revenue",
  contributions: "Contributions",
  investment_income: "Investment income",
  expenses: "Expenses",
  program: "Program spending",
  support: "Support spending",
  net_assets: "Ending net assets",
  total_assets: "Total assets",
  cash_and_investments: "Cash and investments",
} as const;
export type Metric = keyof typeof METRICS;

export const chartRequestSchema = z.object({
  kind: z
    .enum([
      "trend",
      "program_share",
      "contribution_sources",
      "expense_breakdown",
      "cumulative_investment",
      "topic_figures",
    ])
    .describe(
      "trend: financial-statement dollar metrics per year; program_share: % of expenses spent on " +
        "programs per year; contribution_sources / expense_breakdown: one year's statement lines; " +
        "cumulative_investment: the reports' own 'invested since 1991' totals; topic_figures: the " +
        "figures the reports state about a topic (trees planted, oyster reefs, money for a park…)",
    ),
  topic: z
    .string()
    .optional()
    .describe(
      "For kind=topic_figures: what the figures are about, in a few words, e.g. 'tree planting'",
    ),
  unit: z
    .string()
    .optional()
    .describe("For kind=topic_figures: 'USD' for money, or a count unit like 'trees' or 'acres'"),
  style: z
    .enum(["bars", "pie"])
    .optional()
    .describe("For contribution_sources / expense_breakdown: 'pie' for a pie (sector) chart"),
  metrics: z
    .array(z.enum(Object.keys(METRICS) as [Metric, ...Metric[]]))
    .max(3)
    .optional()
    .describe("For kind=trend: up to 3 metrics in the same units, e.g. ['revenue', 'expenses']"),
  fromYear: z.number().int().optional().describe("First fiscal year (trend, program_share)"),
  toYear: z.number().int().optional().describe("Last fiscal year (trend, program_share)"),
  year: z
    .number()
    .int()
    .optional()
    .describe("The fiscal year (contribution_sources, expense_breakdown)"),
});
export type ChartRequest = z.infer<typeof chartRequestSchema>;

export type Chart = {
  title: string;
  form: "line" | "bar" | "lines" | "pie";
  unit: string; // "USD", "percent", or a count unit ("trees", "acres")
  labels: string[];
  series: { name: string; values: (number | null)[] }[];
  // One row per label: the exact printed values and where they are printed.
  table: { label: string; values: string[]; cite: string; note?: string }[];
  labelHeader?: string; // the table's first column ("Year" / "Line" by default)
  noteHeader?: string; // a column of row notes, when rows have them
  caveat: string;
};

/** The reports don't have what was asked: say so, and draw nothing else in its place. */
export class NoChartData extends Error {}

/** One year's statement lines in a pie only when it reads as one (all positive, ≤ 6 slices). */
export const PIE_MAX = 6;
