// The annual reports' text, page by page, straight from the PDFs (poppler's pdftotext): the ground
// truth that extraction and answers are checked against.
//
//   bun run reports:pdf-find 2025 0 "investment income"   # year, page (0 = every page), regex
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../../../data/tpwf");

type ReportFile = { year: number; file: string };

const cache = new Map<number, string[]>();

export async function reportYears(): Promise<number[]> {
  const list = (await Bun.file(join(DIR, "reports.json")).json()) as ReportFile[];
  return list.map((r) => r.year).toSorted();
}

/** The report's pages (index 0 = PDF page 1), whitespace collapsed. */
export async function pdfPages(year: number): Promise<string[]> {
  const hit = cache.get(year);
  if (hit) return hit;
  const list = (await Bun.file(join(DIR, "reports.json")).json()) as ReportFile[];
  const entry = list.find((r) => r.year === year);
  if (!entry) throw new Error(`no report for ${year}`);
  const text = await Bun.$`pdftotext -enc UTF-8 ${join(DIR, "pdf", entry.file)} -`.text();
  // pdftotext ends every page with a form feed.
  const pages = text.split("\f").map((p) => p.replace(/\s+/g, " ").trim());
  if (pages.at(-1) === "") pages.pop();
  cache.set(year, pages);
  return pages;
}

/**
 * PDF pages (1-based) that print this exact amount, e.g. 51117522 as "51,117,522". Tolerates the
 * stray spaces pdftotext puts inside numbers ("51,11 7, 522"), never a longer number's digits.
 */
export function pagesPrinting(pages: string[], amount: number): number[] {
  const printed = Math.round(Math.abs(amount)).toLocaleString("en-US");
  const body = [...printed].map((c) => (c === "," ? ",\\s?" : c)).join("\\s?");
  const re = new RegExp(`(?<![\\d,])${body}(?![\\d,]*\\d)`);
  return pages.flatMap((t, i) => (re.test(t) ? [i + 1] : []));
}

if (import.meta.main) {
  const [year, page, pattern] = process.argv.slice(2);
  if (!year || page === undefined || !pattern) {
    console.error('usage: bun run reports:pdf-find <year> <page|0> "<regex>"');
    process.exit(2);
  }
  const pages = await pdfPages(Number(year));
  const re = new RegExp(pattern, "gi");
  const wanted = Number(page);
  pages.forEach((text, i) => {
    if (wanted && i + 1 !== wanted) return;
    for (const m of text.matchAll(re)) {
      const at = m.index ?? 0;
      console.log(`p.${i + 1}: …${text.slice(Math.max(0, at - 160), at + 200)}…`);
    }
  });
}
