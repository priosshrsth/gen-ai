-- Idempotent: runs on every server start and `bun run reports:ingest`.
-- CedarDB has a built-in vector type (no extension) but no vector index: at a few thousand rows
-- an exact scan takes milliseconds. Tags live in report_tags, not text[] columns, because
-- CedarDB's `&&` on text[] is broken.

create table if not exists report_documents (
  year        int primary key,               -- the report's year (one report per year)
  url         text not null,
  file        text not null,
  pages       int not null,
  loaded_at   timestamptz not null default now()
);

-- One row per line of the condensed financial statements. Only one report's numbers per fiscal
-- year: the latest report that prints that year (it may restate the earlier one).
create table if not exists report_financial_lines (
  id          bigserial primary key,
  fiscal_year int not null,
  report_year int not null,                  -- the report these numbers were taken from
  page        int not null,
  unaudited   boolean not null,
  position    int not null,                  -- order as printed
  kind        text not null,                 -- LINE_KINDS in reports.extraction.ts
  label       text not null,                 -- as printed
  amount      numeric(16, 2) not null,       -- USD
  program     text                           -- program_item lines: PROGRAMS key
);
create index if not exists report_financial_lines_year_idx on report_financial_lines (fiscal_year);

-- Where two reports print different numbers for the same fiscal year (a restatement). Shown with
-- that year's figures, so answers can flag it.
create table if not exists report_financial_notes (
  fiscal_year int not null,
  note        text not null
);

-- Numbers stated in the stories: "$1.5 million raised for Rockport", "215,000 acres conserved".
create table if not exists report_figures (
  id          bigserial primary key,
  report_year int not null,
  page        int not null,
  value       numeric(18, 2) not null,
  unit        text not null,                 -- USD, acres, people, fish…
  kind        text not null,                 -- raised, invested, granted, count…
  at_least    boolean not null,
  cumulative  boolean not null,
  period_from int,
  period_to   int,
  description text not null,
  project     text,
  places      text not null default '',      -- "; "-separated
  quote       text not null,
  embedding   vector(1024) not null
);

-- Columns added later are in MIGRATIONS (reports.service.ts): CedarDB runs an ALTER only as the
-- first statement of a transaction, so they can't sit in this file.

-- Report text, split into passages for semantic search.
create table if not exists report_chunks (
  id          bigserial primary key,
  report_year int not null,
  page        int not null,
  chunk_no    int not null,
  summary     text not null,                 -- what the page is about
  places      text not null default '',
  projects    text not null default '',
  body        text not null,
  embedding   vector(1024) not null
);

-- Region and program tags for figures and chunks (exact filters for the agent's tools).
create table if not exists report_tags (
  target      text not null check (target in ('figure', 'chunk')),
  target_id   bigint not null,
  kind        text not null check (kind in ('region', 'program')),
  value       text not null
);
create index if not exists report_tags_idx on report_tags (target, kind, value);
