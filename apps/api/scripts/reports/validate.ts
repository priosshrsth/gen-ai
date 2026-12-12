// Checks the extracted financial statements: line items must add up to the printed totals, and a
// year printed in two reports (this year's report and next year's comparison column) must agree.
//   bun run reports:validate
// Exits 1 on any arithmetic error. Differences between reports are printed as notes: a later
// report can restate a year, and the ingest keeps the latest report's figures.
import { checkColumn, compareYears } from "#src/features/reports/reports.checks";
import type { ReportExtraction } from "#src/features/reports/reports.extraction";
import { extractedPath, loadSources } from "./sources";

const reports: ReportExtraction[] = [];
for (const s of await loadSources()) {
  const file = Bun.file(extractedPath(s.year));
  if (await file.exists()) reports.push((await file.json()) as ReportExtraction);
  else console.warn(`${s.year}: not extracted yet`);
}

let errors = 0;
for (const r of reports) {
  if (!r.statement) {
    console.info(`${r.reportYear}: no financial statement`);
    continue;
  }
  for (const col of r.statement.columns) {
    const problems = checkColumn(col);
    errors += problems.length;
    const where = `${r.reportYear} report, ${col.fiscalYear} column (p. ${r.statement.page})`;
    console.info(problems.length ? `✗ ${where}\n  ${problems.join("\n  ")}` : `✓ ${where}`);
  }
}

const notes = compareYears(reports);
if (notes.length)
  console.info(`\nDifferences between reports (later report wins):\n  ${notes.join("\n  ")}`);

console.info(errors ? `\n${errors} arithmetic problem(s).` : "\nAll statements add up.");
process.exit(errors ? 1 : 0);
