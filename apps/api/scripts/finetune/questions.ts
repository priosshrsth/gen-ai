// Step 1 of the fine-tune data: training questions. Writes data/tpwf/finetune/questions.jsonl.
//
//   bun run finetune:questions [--figures 400]
//
// Sources: (a) Claude turns batches of extracted figures into natural user questions, spread over
// all report years; (b) financial-statement templates; (c) region × program questions; (d) traps
// whose right answer is "the reports don't cover it"; (e) donor, investor-style, visitor and chart
// questions (questions-users.ts). Questions close to an eval question (eval.golden.ts and
// eval.golden-users.ts) are dropped, so both evals stay held-out tests.
import { sql } from "#src/lib/db";
import { PROGRAMS, REGIONS } from "#src/features/reports/reports.taxonomy";

import { GOLDEN_QUESTIONS } from "#scripts/reports/eval.golden";
import { USER_QUESTIONS } from "#scripts/reports/eval.golden-users";
import { jsonArray, runClaude } from "./claude-cli";
import { OUT_DIR, type Question } from "./paths";
import {
  chartQuestions,
  donorQuestions,
  judgmentAndGapQuestions,
  visitorQuestions,
} from "./questions-users";

// Both eval sets stay held out: the core 80 and the donor / investor / visitor 40.
const GOLDEN = [...GOLDEN_QUESTIONS, ...USER_QUESTIONS];

const args = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const FIGURES = flag("--figures", 400);
const BATCH = 25;

// ---- (a) questions from figures, written by Claude ----
type FigureRow = { id: string; report_year: number; description: string; project: string | null };

async function sampleFigures(n: number): Promise<FigureRow[]> {
  const rows = (await sql`
    select id::text, report_year, description, project from report_figures
    where unit <> 'percent' order by report_year, random()`) as FigureRow[];
  // Round-robin over years, so every report gets questions.
  const byYear = Map.groupBy(rows, (r) => r.report_year);
  const out: FigureRow[] = [];
  for (let i = 0; out.length < n && i < rows.length; i++)
    for (const list of byYear.values()) {
      const row = list[i];
      if (row && out.length < n) out.push(row);
    }
  return out;
}

const WRITER = `You write realistic questions that a donor, journalist or board member would ask a
chatbot about the Texas Parks and Wildlife Foundation (TPWF), based on facts from its annual reports.
For each numbered fact, write TWO different questions that the fact answers: one specific, and one
broader that a person would ask without knowing the detail (it can need more than this fact). Vary the style: "how much", "what
happened", "what did TPWF do for…", "who helped…", comparisons, "why…". Don't copy the fact's wording
or reveal its numbers in the question. Mention the year only when a real person would. Reply with a
JSON array of {"n": <fact number>, "question": "..."} (two entries per fact) and nothing else.`;

async function figureQuestions(): Promise<Question[]> {
  const figures = await sampleFigures(FIGURES);
  const out: Question[] = [];
  for (let i = 0; i < figures.length; i += BATCH) {
    const batch = figures.slice(i, i + BATCH);
    const facts = batch
      .map((f, j) => `${j + 1}. (${f.report_year} report) ${f.description}`)
      .join("\n");
    const reply = await runClaude([
      "--model",
      "sonnet",
      "--tools",
      "",
      "--",
      `${WRITER}\n\nFacts:\n${facts}`,
    ]);
    for (const q of jsonArray<{ n: number; question: string }>(reply)) {
      const f = batch[q.n - 1];
      if (!f || !q.question) continue;
      const n = out.filter((o) => o.id.startsWith(`fig-${f.id}-`)).length; // two per fact
      out.push({ id: `fig-${f.id}-${n}`, question: q.question.trim(), source: "figure" });
    }
    console.error(`figure questions: ${out.length}/${figures.length}`);
  }
  return out;
}

// ---- (b) financial statements ----
function financialQuestions(): Question[] {
  const years = Array.from({ length: 13 }, (_, i) => 2013 + i);
  const one = [
    (y: number) => `What were TPWF's total revenue and expenses in ${y}?`,
    (y: number) => `How much of TPWF's spending went to programs in ${y}?`,
    (y: number) => `Where did TPWF's contributions come from in ${y}?`,
    (y: number) => `How did TPWF's investments do in ${y}?`,
    (y: number) => `Did TPWF spend more than it took in during ${y}?`,
    (y: number) => `What were TPWF's net assets at the end of ${y}?`,
  ];
  const out: Question[] = [];
  for (const y of years)
    one.forEach((f, i) => out.push({ id: `fin-${y}-${i}`, question: f(y), source: "financials" }));
  for (const [a, b] of [
    [2015, 2016],
    [2018, 2019],
    [2020, 2021],
    [2022, 2023],
    [2023, 2024],
    [2024, 2025],
    [2013, 2025],
  ])
    out.push({
      id: `fin-cmp-${a}-${b}`,
      question: `How did TPWF's revenue and spending change from ${a} to ${b}?`,
      source: "financials",
    });
  for (const [a, b] of [
    [2013, 2017],
    [2016, 2020],
    [2019, 2023],
    [2021, 2025],
  ])
    out.push({
      id: `fin-range-${a}-${b}`,
      question: `How much did TPWF raise and spend in total from ${a} to ${b}?`,
      source: "financials",
    });
  return out;
}

// ---- (c) region × program ----
function regionQuestions(): Question[] {
  const short = (label: string) => label.split(" (")[0]?.split(":")[0] ?? label;
  const out: Question[] = [];
  for (const [r, rl] of Object.entries(REGIONS)) {
    if (r === "statewide") continue;
    for (const [p, pl] of Object.entries(PROGRAMS)) {
      if (p === "operations") continue;
      out.push({
        id: `reg-${r}-${p}`,
        question: `What has TPWF done for ${short(pl).toLowerCase()} in ${short(rl)}?`,
        source: "region",
      });
    }
  }
  return out;
}

// ---- (d) traps: the right answer says what the reports don't cover ----
function trapQuestions(): Question[] {
  const qs = [
    ...[2026, 2027, 2030].map((y) => `What did TPWF accomplish in ${y}?`),
    ...[2008, 2010, 2011].map((y) => `How much money did TPWF raise in ${y}?`),
    "How much did TPWF give to Yellowstone National Park?",
    "What did TPWF do in Oklahoma?",
    "How much did TPWF spend on the San Antonio Zoo?",
    "Who is TPWF's current CEO and what is their salary?",
    "How much does TPWF pay its staff in total?",
    "What is the Texas Parks and Wildlife Department's annual budget?",
    "How much did TPWF spend in the Panhandle in 2019?",
    "How much did TPWF spend per acre of land it conserved?",
    "What was TPWF's audited revenue in 2021?",
    "How many volunteers did TPWF have in 2014?",
    "What are TPWF's plans for 2027?",
    "How much did TPWF raise from its 2020 gala?",
  ];
  return qs.map((question, i) => ({ id: `trap-${i}`, question, source: "trap" }));
}

// ---- keep the eval held out ----
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .match(/[a-z0-9']+/g)
      ?.filter((w) => w.length > 3) ?? [],
  );
export function nearEval(q: string): boolean {
  const a = words(q);
  return GOLDEN.some((g) => {
    const b = words(g.question);
    const shared = [...a].filter((w) => b.has(w)).length;
    return shared / Math.max(1, new Set([...a, ...b]).size) >= 0.6; // Jaccard
  });
}

if (import.meta.main) {
  const all = [
    ...financialQuestions(),
    ...regionQuestions(),
    ...trapQuestions(),
    ...donorQuestions(),
    ...judgmentAndGapQuestions(),
    ...visitorQuestions(),
    ...chartQuestions(),
    ...(args.includes("--no-figures") ? [] : await figureQuestions()),
  ];
  const seen = new Set<string>();
  const kept = all.filter((q) => {
    const key = q.question.toLowerCase();
    if (seen.has(key) || nearEval(q.question)) return false;
    seen.add(key);
    return true;
  });
  await Bun.write(
    `${OUT_DIR}/questions.jsonl`,
    kept.map((q) => JSON.stringify(q)).join("\n") + "\n",
  );
  const bySource = Object.groupBy(kept, (q) => q.source);
  console.log(
    `${kept.length} questions (${all.length - kept.length} dropped as duplicates or close to an eval question):`,
    Object.fromEntries(Object.entries(bySource).map(([k, v]) => [k, v?.length])),
  );
  await sql.close();
}
