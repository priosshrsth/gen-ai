// Pulls the financial statement, every stated figure, and per-page tags out of each annual report
// with Claude (`claude -p`), into data/tpwf/extracted/<year>.json. Runs once; review the JSON and
// `bun run reports:validate` before `bun run reports:ingest`.
//   bun run reports:extract            all reports not extracted yet
//   bun run reports:extract 2019 2020  only these years (re-extracts them)
import { mkdir } from "node:fs/promises";

import { runClaudeJson } from "#src/lib/claude-cli";
import { pdfPages } from "#src/features/reports/pdf-text";
import { ReportExtraction, type ReportSource } from "#src/features/reports/reports.extraction";
import { describeList, PROGRAMS, REGIONS } from "#src/features/reports/reports.taxonomy";
import { DATA_DIR, extractedPath, loadSources } from "./sources";

const MODEL = "opus"; // a `claude --model` alias; one-off job, so the most careful reader
const CONCURRENCY = 3;
const TIMEOUT_MS = 20 * 60_000;

const looksFinancial = (text: string) => /net assets/i.test(text);

async function buildPrompt(source: ReportSource): Promise<string> {
  const pdf = `${DATA_DIR}/pdf/${source.file}`;
  const raw = await pdfPages(pdf, "raw");
  const layout = await pdfPages(pdf, "layout");
  const pages = raw
    .map((text, i) => {
      const table = looksFinancial(layout[i] ?? "")
        ? `\n\n[Same page, column layout preserved, for the financial tables:]\n${layout[i]}`
        : "";
      return `===== PAGE ${i + 1} =====\n${text}${table}`;
    })
    .join("\n\n");

  return `You are extracting data from the ${source.year} annual report of the Texas Parks and Wildlife Foundation (TPWF), a nonprofit that raises private money for conservation, state parks, game wardens and outdoor education in Texas. The data feeds a question-answering system where accuracy matters more than anything: people will ask how much was raised and spent, and what the impact was in a region or field. Never guess or round a number; copy it exactly.

The PDF is at ${pdf} (${raw.length} pages). Its text, extracted page by page, is below. Text extraction can scramble tables and side-by-side columns. Whenever a number's meaning or column is unclear, especially in the financial statements, open the PDF with the Read tool (pass \`pages\`, e.g. "12" or "12-13") and look at the page itself.

## 1. statement
The condensed financial statements (Statement of Activities / Changes in Net Assets, and Statement of Financial Position), usually near the end. null if the report has none.
- One column per year printed. Many reports print this year and last year side by side: extract both, each with its fiscalYear.
- Copy every line with its printed label and amount. Parentheses are negative.
- Give each line a kind: contribution_item (a source of contributions: individuals, foundations, corporations, government…), contributions_total, revenue_item (any other income, e.g. investment income, special events, other income), revenue_total, program_item (spending on one program), program_total, support_item (development/fundraising, management & general), support_total, expense_total, net_change, net_assets_beginning, net_assets_end, assets_total, liabilities_total, other (anything else, e.g. individual asset lines).
- If a total is printed, include it as its own line; never compute a total that isn't printed.
- For each program_item, set program to the closest area from the list in section 4.
- Check your work: items should add up to the printed totals (rounding aside). If they don't, re-read the page from the PDF.

## 2. figures
Every number the report states in its stories, captions, infographics and "by the numbers" sections (not the statement lines): money raised, invested, granted, pledged or matched for a project or in total, and impact counts (acres conserved, fish stocked, students reached, parks helped, wardens equipped…).
- value is the number as stated ("$1.5 million" → 1500000). Set atLeast for "more than / over / nearly / +", cumulative for multi-year totals ("since 1991").
- description must stand on its own, e.g. "TPWF raised $1.5 million to restore oyster reefs in Copano Bay after Hurricane Harvey."
- quote is the exact sentence from the report. page is the PDF page number.
- Tag places, regions and programs (lists in section 4).
- Skip phone numbers, addresses, dates and page numbers. Skip donor lists' gift ranges.

## 3. pages
One entry per PDF page (${raw.length} in total): a one-sentence summary, and the regions, programs, places and projects the page is about. Donor list and cover pages get empty tags.

## 4. Lists
Regions (Texas Parks and Wildlife travel regions; map each place to its region, use statewide only when the work isn't tied to a place):
${describeList(REGIONS)}

Programs (the fields TPWF funds):
${describeList(PROGRAMS)}

Set reportYear to ${source.year}.

# Report text
${pages}`;
}

async function extract(source: ReportSource): Promise<void> {
  const prompt = await buildPrompt(source);
  const started = Date.now();
  const data = await runClaudeJson({
    prompt,
    schema: ReportExtraction,
    model: MODEL,
    timeoutMs: TIMEOUT_MS,
    tools: ["Read"], // to look at a PDF page when the extracted text is unclear
    maxTurns: 30,
    cwd: new URL("../../../../", import.meta.url).pathname, // repo root, for the PDF path
  });

  await Bun.write(extractedPath(source.year), `${JSON.stringify(data, null, 2)}\n`);
  const { statement, figures, pages } = data;
  console.info(
    `${source.year}: ${statement ? `${statement.columns.length} statement column(s)` : "no statement"}, ` +
      `${figures.length} figures, ${pages.length} pages tagged (${Math.round((Date.now() - started) / 1000)}s)`,
  );
}

const years = process.argv.slice(2).map(Number);
const sources = await loadSources();
const todo: ReportSource[] = [];
for (const s of sources) {
  if (years.length ? years.includes(s.year) : !(await Bun.file(extractedPath(s.year)).exists()))
    todo.push(s);
}
await mkdir(`${DATA_DIR}/extracted`, { recursive: true });
console.info(
  `Extracting ${todo.map((s) => s.year).join(", ") || "nothing (all done)"} with ${MODEL}…`,
);

const failed: number[] = [];
const queue = [...todo];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try {
        await extract(s);
      } catch (error) {
        failed.push(s.year);
        console.error(
          `${s.year}: FAILED ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }),
);
if (failed.length) {
  console.error(
    `Failed: ${failed.join(", ")}. Re-run: bun run reports:extract ${failed.join(" ")}`,
  );
  process.exit(1);
}
