import { embedQuery, toVectorLiteral } from "#src/llm/embeddings";
import { sql } from "#src/lib/db";

import {
  lexicalTerms,
  mergeHybrid,
  toFigureItem,
  unitVariants,
  type FigureItem,
  type FigureRow,
  type SimilarRow,
} from "./reports.search-utils";
import type { Program, Region } from "./reports.taxonomy";

export type { FigureItem };

// Queries over the TPWF annual reports loaded by scripts/reports/ingest.ts. Plain functions, used
// by the agent's tools (reports.tool.ts). Numbers come from SQL, never from the model.

const SCHEMA_FILE = new URL("./reports.sql", import.meta.url).pathname;

// Columns added after the first version. Each runs alone: CedarDB rejects an ALTER that isn't the
// first statement in its transaction ("Cannot acquire exclusive snapshot locks").
const MIGRATIONS = [
  "alter table report_figures add column if not exists funds text", // FUNDS in reports.extraction.ts
  "alter table report_figures add column if not exists funds_note text",
];

export async function setupReportsDb(): Promise<void> {
  await sql.file(SCHEMA_FILE);
  for (const statement of MIGRATIONS) await sql.unsafe(statement);
}

const SIMILAR_DISTANCE = 0.08;

// ---------- Figures mentioned in the reports ----------

export type FigureFilters = {
  query?: string;
  regions?: Region[];
  programs?: Program[];
  place?: string;
  unit?: string;
  fromYear?: number;
  toYear?: number;
  limit?: number;
};

async function similarFigures(ids: string[]): Promise<Map<string, SimilarRow[]>> {
  if (!ids.length) return new Map();
  const rows = await sql<(SimilarRow & { source_id: string })[]>`
    select a.id as source_id, b.id, b.report_year, b.page, b.value::text as value, b.quote
    from report_figures a
    join report_figures b
      on b.unit = a.unit and b.report_year <> a.report_year and b.value <> a.value
     and (a.embedding <=> b.embedding) < ${SIMILAR_DISTANCE}
    where a.id = any(${ids}::bigint[])
    order by a.id, (a.embedding <=> b.embedding)`;
  const out = new Map<string, SimilarRow[]>();
  for (const r of rows) {
    const list = out.get(r.source_id) ?? [];
    if (list.length < 2) list.push(r);
    out.set(r.source_id, list);
  }
  return out;
}

export type FindFiguresResult = { items: FigureItem[]; hint?: string };

const FIGURE_COLS = sql`
  fg.id, fg.report_year, fg.page, fg.value::text as value, fg.unit, fg.kind, fg.at_least,
  fg.cumulative, fg.period_from, fg.period_to, fg.description, fg.project, fg.places, fg.quote,
  fg.funds, fg.funds_note,
  (select string_agg(value, ', ') from report_tags t where t.target = 'figure' and t.target_id = fg.id and t.kind = 'region') as regions,
  (select string_agg(value, ', ') from report_tags t where t.target = 'figure' and t.target_id = fg.id and t.kind = 'program') as programs`;

/** CedarDB-safe OR chain of `col ilike '%term%'` across the given columns and terms. */
function ilikeTerms(columns: string[], terms: string[]) {
  const parts = terms.flatMap((t) => columns.map((c) => sql`${sql.unsafe(c)} ilike ${`%${t}%`}`));
  if (!parts.length) return sql``;
  const joined = parts.reduce((acc, part) => sql`${acc} or ${part}`);
  return sql`and (${joined})`;
}

const figureWhere = (f: FigureFilters, units: string[] | null) => sql`
  where fg.report_year between ${f.fromYear ?? 0} and ${f.toYear ?? 9999}
    ${units ? sql`and lower(fg.unit) = any(${units}::text[])` : sql``}
    ${f.place ? ilikeTerms(["fg.places", "fg.description", "coalesce(fg.project, '')", "fg.quote"], [f.place]) : sql``}
    ${tagFilter("figure", "fg.id", "region", f.regions)}
    ${tagFilter("figure", "fg.id", "program", f.programs)}`;

export async function findFigures(
  f: FigureFilters,
  signal?: AbortSignal,
): Promise<FindFiguresResult> {
  const limit = f.limit ?? 15;
  const where = figureWhere(f, unitVariants(f.unit));
  let rows: FigureRow[];

  if (f.query) {
    const vector = toVectorLiteral(await embedQuery(f.query, signal));
    const terms = lexicalTerms(f.query, f.place);
    const [vecRows, lexRows] = await Promise.all([
      sql<FigureRow[]>`
        select ${FIGURE_COLS}, (fg.embedding <=> ${vector}::vector(1024)) as distance
        from report_figures fg ${where}
        order by distance limit ${Math.max(limit * 2, 24)}`,
      terms.length
        ? sql<FigureRow[]>`
            select ${FIGURE_COLS} from report_figures fg ${where}
            ${ilikeTerms(["fg.places", "fg.description", "coalesce(fg.project, '')", "fg.quote"], terms)}
            order by fg.report_year desc, fg.value desc limit ${limit}`
        : Promise.resolve([]),
    ]);
    rows = mergeHybrid(vecRows, lexRows, limit);
  } else {
    rows = await sql<FigureRow[]>`
      select ${FIGURE_COLS} from report_figures fg ${where}
      order by fg.report_year desc, fg.value desc limit ${limit}`;
  }

  let hint: string | undefined;
  if (!rows.length && (f.regions?.length || f.programs?.length || f.unit || f.place)) {
    const [broad] = await sql<{ n: number }[]>`
      select count(*)::int as n from report_figures fg
      where fg.report_year between ${f.fromYear ?? 0} and ${f.toYear ?? 9999}`;
    hint = `0 figures matched these filters (${broad?.n ?? 0} figures exist in this year range overall). Try dropping region/program/unit filters or searching with broader keywords.`;
  }

  const similar = await similarFigures(rows.map((r) => r.id));
  return { items: rows.map((r) => toFigureItem(r, similar.get(r.id))), hint };
}

// ---------- Report text ----------

export type SearchFilters = {
  query: string;
  regions?: Region[];
  programs?: Program[];
  place?: string;
  fromYear?: number;
  toYear?: number;
  limit?: number;
};

type ChunkRow = {
  id: string;
  report_year: number;
  page: number;
  summary: string;
  places: string;
  body: string;
  distance?: number;
};

export type SearchReportsResult = {
  items: { cite: string; pageSummary: string; places?: string; text: string }[];
  hint?: string;
};

export async function searchReports(
  f: SearchFilters,
  signal?: AbortSignal,
): Promise<SearchReportsResult> {
  const limit = f.limit ?? 6;
  const vector = toVectorLiteral(await embedQuery(f.query, signal));
  const terms = lexicalTerms(f.query, f.place);
  const where = sql`
    where c.report_year between ${f.fromYear ?? 0} and ${f.toYear ?? 9999}
      ${f.place ? ilikeTerms(["c.places", "c.projects", "c.body"], [f.place]) : sql``}
      ${tagFilter("chunk", "c.id", "region", f.regions)}
      ${tagFilter("chunk", "c.id", "program", f.programs)}`;

  const [vecRows, lexRows] = await Promise.all([
    sql<ChunkRow[]>`
      select c.id, c.report_year, c.page, c.summary, c.places, c.body,
             c.embedding <=> ${vector}::vector(1024) as distance
      from report_chunks c ${where}
      order by distance limit ${Math.max(limit * 3, 20)}`,
    terms.length
      ? sql<ChunkRow[]>`
          select c.id, c.report_year, c.page, c.summary, c.places, c.body
          from report_chunks c ${where}
          ${ilikeTerms(["c.places", "c.projects", "c.summary", "c.body"], terms)}
          order by c.report_year desc, c.page asc limit ${limit}`
      : Promise.resolve([]),
  ]);

  const rows = mergeHybrid(vecRows, lexRows, limit);
  const filtered = Boolean(f.regions?.length || f.programs?.length || f.place);
  const hint = !rows.length
    ? filtered
      ? "No passages matched closely with these filters. Retry without region/program/place filters or with different keywords before concluding the reports don't cover it."
      : "No passages closely matched this query in the annual reports."
    : undefined;
  return {
    items: rows.map((r) => ({
      cite: `[${r.report_year} annual report, p. ${r.page}]`,
      pageSummary: r.summary,
      places: r.places || undefined,
      text: r.body,
    })),
    hint,
  };
}

// ---------- Full page lookup ----------

export type PageResult = {
  found: boolean;
  reportYear: number;
  page: number;
  cite: string;
  summary: string;
  places: string;
  projects: string;
  text: string;
  figures: FigureItem[];
};

export async function getPage(reportYear: number, page: number): Promise<PageResult> {
  const [chunks, figs] = await Promise.all([
    sql<{ summary: string; places: string; projects: string; body: string }[]>`
      select summary, places, projects, body from report_chunks
      where report_year = ${reportYear} and page = ${page} order by chunk_no`,
    sql<FigureRow[]>`
      select ${FIGURE_COLS} from report_figures fg
      where fg.report_year = ${reportYear} and fg.page = ${page} order by fg.id`,
  ]);
  const [first] = chunks;
  return {
    found: chunks.length > 0 || figs.length > 0,
    reportYear,
    page,
    cite: `[${reportYear} annual report, p. ${page}]`,
    summary: first?.summary ?? "",
    places: first?.places ?? "",
    projects: first?.projects ?? "",
    text: chunks.map((c) => c.body).join("\n\n"),
    figures: figs.map((r) => toFigureItem(r)),
  };
}

function tagFilter(
  target: "figure" | "chunk",
  idColumn: string,
  kind: "region" | "program",
  values?: string[],
) {
  if (!values?.length) return sql``;
  return sql`and exists (
    select 1 from report_tags t
    where t.target = ${target} and t.target_id = ${sql.unsafe(idColumn)} and t.kind = ${kind}
      and t.value = any(${values}::text[]))`;
}

// ---------- What's loaded ----------

export async function getCoverage() {
  const [docs, statementYears, figureCounts, places, units] = await Promise.all([
    sql<{ year: number; pages: number }[]>`select year, pages from report_documents order by year`,
    sql<{ fiscal_year: number }[]>`
      select distinct fiscal_year from report_financial_lines order by fiscal_year`,
    sql<{ kind: string; value: string; n: number }[]>`
      select kind, value, count(*)::int as n from report_tags where target = 'figure' group by kind, value order by n desc`,
    sql<{ place: string; n: number }[]>`
      select trim(p) as place, count(*)::int as n
      from report_figures, unnest(string_to_array(places, ';')) as p
      where places <> '' group by trim(p) order by n desc limit 60`,
    sql<{ unit: string; n: number }[]>`
      select unit, count(*)::int as n from report_figures group by unit order by n desc limit 20`,
  ]);
  return {
    reports: docs.map((d) => d.year),
    financialStatementYears: statementYears.map((r) => r.fiscal_year),
    figuresByRegion: Object.fromEntries(
      figureCounts.filter((r) => r.kind === "region").map((r) => [r.value, r.n]),
    ),
    figuresByProgram: Object.fromEntries(
      figureCounts.filter((r) => r.kind === "program").map((r) => [r.value, r.n]),
    ),
    units: units.map((u) => u.unit),
    mostMentionedPlaces: places.map((p) => p.place),
  };
}

export type CoverageResult = Awaited<ReturnType<typeof getCoverage>>;
