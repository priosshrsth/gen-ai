import { getFinancials } from "#src/features/reports/reports-financials.service";
import { sql } from "#src/lib/db";
const { years, missingYears } = await getFinancials(2010, 2025);
console.log("missing", missingYears);
for (const y of years)
  console.log(
    y.fiscalYear,
    "rev",
    y.revenue.total,
    "contr",
    y.revenue.contributions,
    "exp",
    y.expenses.total,
    "prog",
    y.expenses.program,
    "supp",
    y.expenses.support,
    "share",
    y.expenses.programShare,
    "NA",
    y.netAssetsEnd,
    "TA",
    y.balanceSheet.totalAssets,
    "liab",
    (y.balanceSheet as any).totalLiabilities,
    "lines",
    y.expenses.lines.map((l) => `${l.label}=${l.amount}`).join(";"),
  );
for (const t of [
  "990",
  "salary",
  "compensation",
  "tax-deductible",
  "501(c)",
  "EIN",
  "Chief Executive",
  "President",
  "Board of Trustees",
  "endowment",
  "donate",
  "tpwf.org",
  "audited",
  "Charity Navigator",
  "volunteer",
]) {
  const r =
    await sql`select report_year, page from report_chunks where content ilike ${"%" + t + "%"} order by report_year limit 40`.catch(
      (e) => [{ err: String(e) }],
    );
  console.log(
    t.padEnd(18),
    r.length,
    JSON.stringify(r.slice(0, 8).map((x: any) => x.err ?? `${x.report_year}:${x.page}`)),
  );
}
process.exit(0);
