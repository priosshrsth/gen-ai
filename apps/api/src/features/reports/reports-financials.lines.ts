// One printed line of a financial statement, as stored in report_financial_lines.
export type LineRow = {
  fiscal_year: number;
  report_year: number;
  page: number;
  unaudited: boolean;
  kind: string;
  label: string;
  amount: string; // numeric comes back as a string: no float rounding
  program: string | null;
};

// Each line carries the page that prints it: the statement of activities and the balance sheet
// can be on facing pages (2022: activities p. 21, balance sheet p. 20).
export const activityPage = (lines: LineRow[]) =>
  lines.find((l) => l.kind === "revenue_total" || l.kind === "expense_total")?.page;

export function balanceSheetCite(
  lines: LineRow[],
  activities: number,
  citeOf: (page: number) => string,
) {
  const sheet = lines.find(
    (l) => l.kind === "assets_total" || (l.kind === "other" && /^cash/i.test(l.label)),
  );
  return sheet && sheet.page !== activities ? { cite: citeOf(sheet.page) } : {};
}

/** Ending net assets' own page, when the activities page doesn't print them. */
export function netAssetsEndCite(
  lines: LineRow[],
  activities: number,
  citeOf: (page: number) => string,
) {
  const end = lines.find((l) => l.kind === "net_assets_end");
  return end && end.page !== activities ? { netAssetsEndCite: citeOf(end.page) } : {};
}
