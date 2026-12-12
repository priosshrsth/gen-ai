import z from "zod";

import { PROGRAM_IDS, REGION_IDS } from "./reports.taxonomy";

// What we pull out of one annual report, once, with Claude (scripts/reports/extract.ts). The
// result is saved as data/tpwf/extracted/<year>.json, checked by scripts/reports/validate.ts,
// and loaded into the database by scripts/reports/ingest.ts.

export const LINE_KINDS = [
  "contribution_item", // Individuals, Foundations, Corporations, Government, Bequests…
  "contributions_total",
  "revenue_item", // Investment income, Other income, Special events… (not a contribution)
  "revenue_total", // Total revenues and additions to net assets
  "program_item", // one program's spending: Conservation, Gear Up, Conserve, Engage…
  "program_total",
  "support_item", // Development / fundraising, Management & general
  "support_total",
  "expense_total", // Total expenses and deductions
  "net_change", // Increase / (decrease) in net assets
  "net_assets_beginning",
  "net_assets_end",
  "assets_total",
  "liabilities_total",
  "other",
] as const;

const StatementLine = z.object({
  kind: z.enum(LINE_KINDS),
  label: z.string().describe("The line's label exactly as printed, e.g. 'Gear Up'"),
  amount: z
    .number()
    .describe("US dollars, as printed. Parentheses mean negative: (5,926,112) → -5926112"),
  program: z
    .enum(PROGRAM_IDS)
    .nullable()
    .describe("For program_item only: the closest program area. null for every other kind."),
});

const StatementColumn = z.object({
  fiscalYear: z.number().int().describe("The year this column of numbers is for"),
  lines: z.array(StatementLine),
});

// Whose money a figure is (filled in by scripts/reports/classify-figures.ts). Without it, "$800
// million in Deepwater Horizon settlement funds" reads like TPWF's impact.
export const FUNDS = {
  tpwf: "Money TPWF raised, received, invested, granted or spent, including donors' gifts to TPWF or its programs",
  others:
    "Money from others that did not go through TPWF (government, settlement funds, other organizations), or a project's total cost where TPWF's share isn't stated",
  combined:
    "A total that explicitly combines TPWF money with others' (e.g. 'private and public funds', 'TPWF and TPWD')",
  not_money: "Not an amount of money (acres, people, fish, licenses…)",
} as const;
export const FUNDS_IDS = Object.keys(FUNDS) as [keyof typeof FUNDS, ...(keyof typeof FUNDS)[]];

const Figure = z.object({
  value: z
    .number()
    .describe("The number as stated. '$1.5 million' → 1500000; '215,000+ acres' → 215000"),
  unit: z
    .string()
    .describe(
      "'USD' for money; otherwise a short plural noun: acres, people, fish, miles, parks, projects, students…",
    ),
  kind: z
    .enum([
      "raised",
      "invested",
      "granted",
      "spent",
      "pledged",
      "goal", // a fundraising target ("is raising $9 million", "a $100 million campaign"), not money raised
      "matched",
      "valued",
      "count",
      "other",
    ])
    .describe(
      "What the number is: money raised/invested/granted/spent, 'goal' for a fundraising target not yet reached ('is raising', 'launched a $X campaign'), or 'count' for impact numbers",
    ),
  atLeast: z.boolean().describe("true when written as 'more than', 'over', '+', 'nearly'"),
  cumulative: z
    .boolean()
    .describe("true when it covers many years ('since 1991', 'to date', 'over the last decade')"),
  periodFrom: z.number().int().nullable().describe("First year the figure covers, if stated"),
  periodTo: z.number().int().nullable().describe("Last year the figure covers, if stated"),
  description: z
    .string()
    .describe("One self-contained sentence: what was funded/achieved, by whom, where"),
  project: z.string().nullable().describe("Project, campaign or program name, if any"),
  places: z
    .array(z.string())
    .describe("Specific places named: parks, counties, cities, rivers, bays"),
  regions: z.array(z.enum(REGION_IDS)),
  programs: z.array(z.enum(PROGRAM_IDS)),
  page: z.number().int().describe("PDF page number (1-based) the figure appears on"),
  quote: z.string().describe("The exact sentence from the report that states this number"),
  funds: z.enum(FUNDS_IDS).optional(),
  fundsNote: z.string().optional().describe("Who the money is from or whose it is, in a few words"),
});

const PageTags = z.object({
  page: z.number().int(),
  summary: z.string().describe("One sentence: what this page is about"),
  regions: z.array(z.enum(REGION_IDS)),
  programs: z.array(z.enum(PROGRAM_IDS)),
  places: z.array(z.string()),
  projects: z.array(z.string()),
});

export const ReportExtraction = z.object({
  reportYear: z.number().int(),
  statement: z
    .object({
      title: z
        .string()
        .describe("e.g. 'Condensed Statement of Activities and Changes in Net Assets'"),
      page: z.number().int(),
      unaudited: z.boolean().describe("true if the report says the statement is unaudited"),
      columns: z
        .array(StatementColumn)
        .describe("One per year column printed (often this year and last year)"),
    })
    .nullable()
    .describe("null when the report has no financial statement"),
  figures: z.array(Figure).describe("Every number in the report's text and infographics"),
  pages: z.array(PageTags).describe("One entry per PDF page"),
});

export type ReportExtraction = z.infer<typeof ReportExtraction>;
export type StatementLine = z.infer<typeof StatementLine>;
export type ExtractedFigure = z.infer<typeof Figure>;

// The reports to load. `file` is in data/tpwf/pdf/.
export type ReportSource = { year: number; file: string; url: string };
