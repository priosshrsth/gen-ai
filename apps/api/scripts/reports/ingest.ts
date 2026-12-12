// Loads the extracted reports into CedarDB: financial statement lines, stated figures, and the
// report text as embedded passages. Re-runnable: each report's rows are replaced.
//   bun run reports:ingest   (needs Ollama for embeddings, and the database)
import { chunkText } from "#src/features/reports/chunk-text";
import { pdfPages } from "#src/features/reports/pdf-text";
import { checkColumn, hasActivities, restatements } from "#src/features/reports/reports.checks";
import type { ReportExtraction, ReportSource } from "#src/features/reports/reports.extraction";
import { setupReportsDb } from "#src/features/reports/reports.service";
import { programAreaForLine } from "#src/features/reports/reports.taxonomy";
import { embedDocuments, toVectorLiteral } from "#src/llm/embeddings";
import { sql } from "#src/lib/db";
import { pagesPrinting, pdfPages as pdfPageTexts } from "./pdf-text";
import { DATA_DIR, extractedPath, loadSources } from "./sources";

const MIN_PAGE_CHARS = 80; // covers, photo pages

function vectorAt(vectors: number[][], i: number): number[] {
  const vector = vectors[i];
  if (!vector) throw new Error(`Missing embedding ${i}`);
  return vector;
}

function insertedId(rows: { id: string }[]): string {
  const id = rows[0]?.id;
  if (!id) throw new Error("Insert returned no id");
  return id;
}

async function ingestReport(source: ReportSource, data: ReportExtraction): Promise<void> {
  const pages = await pdfPages(`${DATA_DIR}/pdf/${source.file}`, "raw");
  const tagsByPage = new Map(data.pages.map((p) => [p.page, p]));

  const chunks = pages.flatMap((text, i) => {
    const page = i + 1;
    if (text.replace(/\s/g, "").length < MIN_PAGE_CHARS) return [];
    const tags = tagsByPage.get(page);
    return chunkText(text).map((body, chunkNo) => ({ page, chunkNo, body, tags }));
  });
  // The page summary goes in front of each passage: it tells the embedding what a fragment is about.
  const chunkVectors = await embedDocuments(
    chunks.map(
      (c) =>
        `TPWF ${source.year} annual report, page ${c.page}. ${c.tags?.summary ?? ""}\n\n${c.body}`,
    ),
  );
  const figureVectors = await embedDocuments(
    data.figures.map((f) =>
      [f.description, f.project, f.places.join(", ")].filter(Boolean).join(" — "),
    ),
  );

  await sql.begin(async (tx) => {
    const old = (target: string) =>
      tx`delete from report_tags where target = ${target} and target_id in (
           select id from ${tx(target === "figure" ? "report_figures" : "report_chunks")} where report_year = ${source.year})`;
    await old("figure");
    await old("chunk");
    await tx`delete from report_figures where report_year = ${source.year}`;
    await tx`delete from report_chunks where report_year = ${source.year}`;
    await tx`
      insert into report_documents (year, url, file, pages) values (${source.year}, ${source.url}, ${source.file}, ${pages.length})
      on conflict (year) do update set url = excluded.url, file = excluded.file, pages = excluded.pages, loaded_at = now()`;

    const tag = async (target: string, id: string, regions: string[], programs: string[]) => {
      for (const value of new Set(regions))
        await tx`insert into report_tags (target, target_id, kind, value) values (${target}, ${id}, 'region', ${value})`;
      for (const value of new Set(programs))
        await tx`insert into report_tags (target, target_id, kind, value) values (${target}, ${id}, 'program', ${value})`;
    };

    for (const [i, f] of data.figures.entries()) {
      const rows = await tx<{ id: string }[]>`
        insert into report_figures (report_year, page, value, unit, kind, at_least, cumulative, period_from,
                                    period_to, description, project, places, quote, funds, funds_note, embedding)
        values (${source.year}, ${f.page}, ${f.value}, ${f.unit}, ${f.kind}, ${f.atLeast}, ${f.cumulative},
                ${f.periodFrom}, ${f.periodTo}, ${f.description}, ${f.project}, ${f.places.join("; ")},
                ${f.quote}, ${f.funds ?? null}, ${f.fundsNote ?? null}, ${toVectorLiteral(vectorAt(figureVectors, i))}::vector(1024))
        returning id`;
      await tag("figure", insertedId(rows), f.regions, f.programs);
    }

    for (const [i, c] of chunks.entries()) {
      const rows = await tx<{ id: string }[]>`
        insert into report_chunks (report_year, page, chunk_no, summary, places, projects, body, embedding)
        values (${source.year}, ${c.page}, ${c.chunkNo}, ${c.tags?.summary ?? ""}, ${c.tags?.places.join("; ") ?? ""},
                ${c.tags?.projects.join("; ") ?? ""}, ${c.body}, ${toVectorLiteral(vectorAt(chunkVectors, i))}::vector(1024))
        returning id`;
      await tag("chunk", insertedId(rows), c.tags?.regions ?? [], c.tags?.programs ?? []);
    }
  });
  console.info(
    `${source.year}: ${data.figures.length} figures, ${chunks.length} passages from ${pages.length} pages`,
  );
}

/**
 * One statement column per fiscal year: the latest report's that adds up. A column with revenue
 * and spending beats a balance-sheet-only one (a report often prints only last year's balance sheet).
 */
async function loadFinancials(reports: ReportExtraction[]): Promise<void> {
  type Statement = NonNullable<ReportExtraction["statement"]>;
  type Pick = { reportYear: number; statement: Statement; column: Statement["columns"][number] };
  const chosen = new Map<number, Pick>();
  for (const report of [...reports].sort((a, b) => a.reportYear - b.reportYear)) {
    const statement = report.statement;
    if (!statement) continue;
    for (const column of statement.columns) {
      const problems = checkColumn(column);
      if (problems.length) {
        console.warn(
          `  skipped ${column.fiscalYear} column of the ${report.reportYear} report: ${problems.join("; ")}`,
        );
        continue;
      }
      const current = chosen.get(column.fiscalYear);
      if (current && hasActivities(current.column) && !hasActivities(column)) continue;
      chosen.set(column.fiscalYear, { reportYear: report.reportYear, statement, column }); // later reports overwrite earlier ones
    }
  }
  const unknown = new Set<string>();
  const areaFor = (line: { kind: string; label: string }) => {
    if (line.kind !== "program_item") return null;
    const area = programAreaForLine(line.label);
    if (area === undefined) unknown.add(line.label);
    return area ?? null;
  };
  // The page each line is printed on (the activities and balance sheet can be on facing pages).
  const texts = new Map<number, string[]>();
  for (const { reportYear } of chosen.values())
    if (!texts.has(reportYear)) texts.set(reportYear, await pdfPageTexts(reportYear));
  const pageOf = (reportYear: number, statementPage: number, amount: number) => {
    const on = amount ? pagesPrinting(texts.get(reportYear) ?? [], amount) : [];
    if (!on.length || on.includes(statementPage)) return statementPage;
    const near = on.filter((p) => Math.abs(p - statementPage) <= 3);
    return (
      near.toSorted((a, b) => Math.abs(a - statementPage) - Math.abs(b - statementPage))[0] ??
      statementPage
    );
  };
  // Each restated figure is cited to the page that prints it, so answers can cite both.
  const statementPage = new Map(reports.map((r) => [r.reportYear, r.statement?.page ?? 0]));
  for (const { reportYear } of reports)
    if (!texts.has(reportYear)) texts.set(reportYear, await pdfPageTexts(reportYear));
  const citeFor = (reportYear: number, amount: number) => {
    const sp = statementPage.get(reportYear) ?? 0;
    const page = pageOf(reportYear, sp, amount);
    return pagesPrinting(texts.get(reportYear) ?? [], amount).includes(page)
      ? `[${reportYear} annual report, p. ${page}]`
      : null;
  };
  await sql.begin(async (tx) => {
    await tx`delete from report_financial_notes`;
    for (const { fiscalYear, note } of restatements(reports, citeFor))
      await tx`insert into report_financial_notes (fiscal_year, note) values (${fiscalYear}, ${note})`;
    await tx`delete from report_financial_lines`;
    for (const [fiscalYear, { reportYear, statement, column }] of chosen) {
      for (const [position, l] of column.lines.entries()) {
        await tx`
          insert into report_financial_lines (fiscal_year, report_year, page, unaudited, position, kind, label, amount, program)
          values (${fiscalYear}, ${reportYear}, ${pageOf(reportYear, statement.page, l.amount)}, ${statement.unaudited},
                  ${position}, ${l.kind}, ${l.label}, ${l.amount}, ${areaFor(l)})`;
      }
    }
  });
  if (unknown.size)
    console.warn(
      `Program lines with no area in PROGRAM_LINE_AREAS (reports.taxonomy.ts), loaded without one: ${[...unknown].join(", ")}`,
    );
  const years = [...chosen.keys()].sort();
  console.info(`Financial statements loaded for ${years.length} fiscal years: ${years.join(", ")}`);
}

if (import.meta.main) {
  await setupReportsDb();
  const reports: ReportExtraction[] = [];
  for (const source of await loadSources()) {
    const file = Bun.file(extractedPath(source.year));
    if (!(await file.exists())) {
      console.warn(
        `${source.year}: not extracted yet, skipped (bun run reports:extract ${source.year})`,
      );
      continue;
    }
    const data = (await file.json()) as ReportExtraction;
    reports.push(data);
    await ingestReport(source, data);
  }
  await loadFinancials(reports);
  await sql.close();
}
