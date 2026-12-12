// Audits the extracted data against the PDFs' own text (pdftotext): the ground truth.
//   bun run reports:audit            # summary + every problem
//   bun run reports:audit --json f   # also write the problems as JSON (for re-extraction)
//
// Statement lines: is the amount printed on the statement's page, on another page, or nowhere?
// Figures: is the value in its quote, and is the quote on its page (or another page)?
// Completeness: dollar amounts printed in the text that no figure or statement line covers.
import type { ReportExtraction } from "#src/features/reports/reports.extraction";
import { pagesPrinting, pdfPages } from "./pdf-text";
import { extractedPath, loadSources } from "./sources";

type Problem = { year: number; page: number; kind: string; detail: string };
const problems: Problem[] = [];
const add = (year: number, page: number, kind: string, detail: string) =>
  problems.push({ year, page, kind, detail });

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9$%.,']+/g, " ")
    .trim();

/** Numbers a quote states, in the units figures use ("$1.5 million" → 1500000). */
function quoteNumbers(quote: string): number[] {
  const out: number[] = [];
  for (const m of quote.matchAll(
    /(\d[\d,]*(?:\.\d+)?)\+?\s*(million|billion|thousand|m\b|k\b)?/gi,
  )) {
    const base = Number((m[1] ?? "").replace(/,/g, ""));
    const mult = { million: 1e6, m: 1e6, billion: 1e9, thousand: 1e3, k: 1e3 }[
      (m[2] ?? "").toLowerCase()
    ];
    out.push(base * (mult ?? 1));
  }
  return out;
}

/** Where a quote is printed: its page, another page, or nowhere (compared on its first 80 chars). */
function quotePage(pages: string[], quote: string, page: number): number | null {
  const probe = norm(quote).slice(0, 80);
  if (probe.length < 12) return page;
  const normed = pages.map(norm);
  if (normed[page - 1]?.includes(probe)) return page;
  // pdftotext can break a sentence across columns: fall back to the first 40 chars.
  const short = probe.slice(0, 40);
  if (normed[page - 1]?.includes(short)) return page;
  // Infographics come out of pdftotext split up and reordered: accept the page if it prints
  // every number in the quote ("$49M", "93%", "75,000").
  const tokens = (s: string) => s.match(/\d[\d,.]*/g)?.map((t) => t.replace(/[.,]$/, "")) ?? [];
  const want = tokens(quote);
  const pageNums = new Set(tokens(pages[page - 1]?.replace(/(\d)\s(?=\d)/g, "$1") ?? ""));
  if (want.length && want.every((t) => pageNums.has(t))) return page;
  const other = normed.findIndex((t) => t.includes(probe) || t.includes(short));
  return other >= 0 ? other + 1 : null;
}

function cover(covered: Map<number, Set<number>>, page: number, value: number) {
  const set = covered.get(page) ?? new Set<number>();
  set.add(value);
  covered.set(page, set);
}

const DOLLARS = /\$\s?(\d[\d,]*(?:\.\d+)?)\+?\s*(million|billion|m\b|k\b)?/gi;

let lines = 0;
let figures = 0;
for (const source of await loadSources()) {
  const file = Bun.file(extractedPath(source.year));
  if (!(await file.exists())) continue;
  const r = (await file.json()) as ReportExtraction;
  const pages = await pdfPages(source.year);
  const covered = new Map<number, Set<number>>(); // page → values covered

  for (const col of r.statement?.columns ?? []) {
    for (const l of col.lines) {
      lines++;
      if (l.amount === 0) continue;
      const on = pagesPrinting(pages, l.amount);
      const sp = r.statement?.page ?? 0;
      for (const p of on) cover(covered, p, Math.abs(l.amount));
      if (!on.length)
        add(
          r.reportYear,
          sp,
          "line-not-printed",
          `FY${col.fiscalYear} ${l.kind} "${l.label}" ${l.amount}`,
        );
      // Ingest stores the nearest page (within 3) that prints the line: only flag what it can't place.
      else if (!on.some((p) => Math.abs(p - sp) <= 3))
        add(
          r.reportYear,
          sp,
          "line-other-page",
          `FY${col.fiscalYear} ${l.kind} "${l.label}" ${l.amount} is on p. ${on.join(", ")}`,
        );
    }
  }

  for (const f of r.figures) {
    figures++;
    cover(covered, f.page, f.value);
    const nums = quoteNumbers(f.quote);
    const inQuote = nums.some((n) => Math.abs(n - f.value) <= Math.max(0.5, f.value * 0.005));
    if (!inQuote && f.unit === "USD")
      add(
        r.reportYear,
        f.page,
        "value-not-in-quote",
        `${f.value} ${f.unit} — "${f.quote.slice(0, 120)}"`,
      );
    const qp = quotePage(pages, f.quote, f.page);
    if (qp === null) add(r.reportYear, f.page, "quote-not-found", `"${f.quote.slice(0, 120)}"`);
    else if (qp !== f.page && qp !== f.page - 1)
      // a sentence can run onto the next page
      add(r.reportYear, f.page, "quote-other-page", `on p. ${qp}: "${f.quote.slice(0, 100)}"`);
  }

  // Completeness: printed dollar amounts on narrative pages that nothing covers.
  pages.forEach((text, i) => {
    const page = i + 1;
    if (page === r.statement?.page) return;
    const have = covered.get(page) ?? new Set<number>();
    for (const m of text.matchAll(DOLLARS)) {
      const base = Number((m[1] ?? "").replace(/,/g, ""));
      const unit = (m[2] ?? "").toLowerCase();
      const value = base * ({ million: 1e6, m: 1e6, billion: 1e9, k: 1e3 }[unit] ?? 1);
      if (!value) continue;
      const hit = [...have].some((v) => Math.abs(v - value) <= Math.max(1, value * 0.005));
      if (!hit)
        add(
          r.reportYear,
          page,
          "uncovered-amount",
          `${m[0].trim()} — …${text.slice(Math.max(0, m.index - 60), m.index + 40)}…`,
        );
    }
  });
}

const byKind = Map.groupBy(problems, (p) => p.kind);
console.info(`Audited ${lines} statement lines and ${figures} figures.\n`);
for (const [kind, list] of byKind) {
  console.info(`## ${kind}: ${list.length}`);
  for (const p of list) console.info(`  ${p.year} p.${p.page}  ${p.detail}`);
  console.info("");
}
const jsonAt = process.argv.indexOf("--json");
const jsonFile = jsonAt > 0 ? process.argv[jsonAt + 1] : undefined;
if (jsonFile) await Bun.write(jsonFile, JSON.stringify(problems, null, 1));
