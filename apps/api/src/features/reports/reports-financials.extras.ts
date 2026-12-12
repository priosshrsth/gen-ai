import type { YearFinancials } from "./reports-financials.service";

// Figures readers ask for that the statements don't print but that follow exactly from them
// (a year's surplus or deficit, averages over a range), computed here so the model copies them
// instead of doing arithmetic.

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** "Revenue minus expenses: $1,122,512 deficit (expenses exceeded revenue)". */
export function balanceLine(y: YearFinancials): string | null {
  if (y.revenue.total === null || y.expenses.total === null) return null;
  const d = y.revenue.total - y.expenses.total;
  return `  Revenue minus expenses: ${usd(Math.abs(d))} ${d >= 0 ? "surplus" : "deficit (expenses exceeded revenue)"}`;
}

/** Averages per year and the deficit years, over the years that have a statement. */
export function rangeSummary(years: YearFinancials[]): string[] {
  if (years.length < 2) return [];
  const avg = (pick: (y: YearFinancials) => number | null) => {
    const vals = years.map(pick).filter((v): v is number => v !== null);
    return vals.length ? usd(vals.reduce((a, b) => a + b, 0) / vals.length) : "n/a";
  };
  const deficits = years.flatMap((y) =>
    y.revenue.total !== null && y.expenses.total !== null && y.expenses.total > y.revenue.total
      ? [`FY ${y.fiscalYear} (by ${usd(y.expenses.total - y.revenue.total)}) ${y.cite}`]
      : [],
  );
  return [
    `Average per year over these ${years.length} statements: revenue ${avg((y) => y.revenue.total)} | contributions ${avg((y) => y.revenue.contributions)} | expenses ${avg((y) => y.expenses.total)}`,
    `Years when expenses exceeded revenue: ${deficits.length ? deficits.join("; ") : "none"}`,
  ];
}
