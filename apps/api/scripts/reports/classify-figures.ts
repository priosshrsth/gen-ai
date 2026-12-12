// Labels whose money each extracted figure is (TPWF's, others', combined, or not money), with
// Claude, reading each figure's quote and its page. Writes `funds` and `fundsNote` into
// data/tpwf/extracted/<year>.json. Then `bun run reports:ingest`.
//   bun run reports:classify            figures without a label yet
//   bun run reports:classify --all      relabel everything
import z from "zod";

import { pdfPages } from "#src/features/reports/pdf-text";
import { FUNDS, FUNDS_IDS, type ReportExtraction } from "#src/features/reports/reports.extraction";
import { describeList } from "#src/features/reports/reports.taxonomy";
import { runClaudeJson } from "#src/lib/claude-cli";
import { DATA_DIR, extractedPath, loadSources } from "./sources";

const MODEL = "sonnet";
const CONCURRENCY = 4;

const Labels = z.object({
  figures: z.array(
    z.object({
      index: z.number().int(),
      funds: z.enum(FUNDS_IDS),
      fundsNote: z
        .string()
        .describe("Whose money, in a few words, e.g. 'TPWF donors', 'BP oil spill settlement'"),
    }),
  ),
});

async function classify(year: number, file: string, all: boolean): Promise<void> {
  const path = extractedPath(year);
  const data = (await Bun.file(path).json()) as ReportExtraction;
  const todo = data.figures.map((f, index) => ({ f, index })).filter(({ f }) => all || !f.funds);
  if (!todo.length) return console.info(`${year}: nothing to label`);

  const pages = await pdfPages(`${DATA_DIR}/pdf/${file}`, "raw");
  const pageNos = [...new Set(todo.map(({ f }) => f.page))].sort((a, b) => a - b);
  const context = pageNos.map((p) => `===== PAGE ${p} =====\n${pages[p - 1] ?? ""}`).join("\n\n");
  const list = todo
    .map(
      ({ f, index }) =>
        `#${index} (page ${f.page}): ${f.value} ${f.unit}, ${f.kind}. ${f.description}\n   Quote: "${f.quote}"`,
    )
    .join("\n");

  const { figures } = await runClaudeJson({
    model: MODEL,
    timeoutMs: 10 * 60_000,
    schema: Labels,
    prompt: `These figures were extracted from the ${year} annual report of the Texas Parks and Wildlife Foundation (TPWF), a nonprofit that raises private money for Texas conservation, state parks and game wardens. For each one, say whose money it is, so nobody presents others' money as TPWF's impact.

Labels:
${describeList(FUNDS)}

Judge from the quote and its page, not from general knowledge. TPWD (Texas Parks and Wildlife Department, the state agency) is not TPWF. Money a donor gave to a TPWF campaign or program is "tpwf". If a figure is the cost or value of a whole project TPWF was part of, and the report doesn't say TPWF paid it all, use "others" and say so in the note. Label every figure below, using its #index.

Figures:
${list}

Pages they appear on:
${context}`,
  });

  const byIndex = new Map(figures.map((f) => [f.index, f]));
  const missing = todo.filter(({ index }) => !byIndex.has(index)).map(({ index }) => index);
  if (missing.length) throw new Error(`no label for figure(s) ${missing.join(", ")}`);
  for (const { index } of todo) {
    const label = byIndex.get(index);
    const figure = data.figures[index];
    if (label && figure) Object.assign(figure, { funds: label.funds, fundsNote: label.fundsNote });
  }
  await Bun.write(path, `${JSON.stringify(data, null, 2)}\n`);
  const counts = Object.groupBy(todo, ({ index }) => byIndex.get(index)?.funds ?? "?");
  console.info(
    `${year}: ${Object.entries(counts)
      .map(([k, v]) => `${k} ${v?.length}`)
      .join(", ")}`,
  );
}

const all = process.argv.includes("--all");
const queue = [...(await loadSources())];
const failed: number[] = [];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try {
        await classify(s.year, s.file, all);
      } catch (error) {
        failed.push(s.year);
        console.error(
          `${s.year}: FAILED ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }),
);
if (failed.length) process.exit(1);
