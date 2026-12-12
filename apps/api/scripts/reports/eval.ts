// Measures the report agent and local fact-checker 100% locally using deterministic golden
// assertions (eval.golden.ts). Optionally compares against Claude Sonnet with `--claude`.
//   bun run reports:eval                 all 18 questions, 100% local (golden + local checker)
//   bun run reports:eval 1 3 4 5 6       only these question numbers
//   bun run reports:eval --suite users   the donor / investor / visitor questions (#101+)
//   bun run reports:eval --agent-only    draft + golden assertions only (skip local checker)
//   bun run reports:eval --claude        also run Claude Sonnet as an independent reference judge
//   bun run reports:eval --recheck <file> re-run only the local checker on a saved run's drafts
import { mkdir } from "node:fs/promises";

import { factCheckAnswer, type FactCheck } from "#src/features/reports/fact-check.service";
import {
  localCheck,
  splitClaims,
  type ClaimVerdict,
} from "#src/features/reports/local-check.service";
import { draftAnswer } from "#src/features/reports/reports-draft";
import { verifyAnswer } from "#src/features/reports/verify-answer";
import { sql } from "#src/lib/db";
import { chatModelLabel, localModelName } from "#src/llm/model";
import { checkGolden, GOLDEN_QUESTIONS, type GoldenResult } from "./eval.golden";
import { USER_QUESTIONS } from "./eval.golden-users";
import { DATA_DIR } from "./sources";

export const QUESTIONS = GOLDEN_QUESTIONS.map((q) => q.question);

type Row = {
  n: number;
  question: string;
  seconds: number;
  toolCalls: string[];
  toolOutputs: string[];
  draft: string;
  numberCheck: {
    unverifiedNumbers: string[];
    unverifiedCitations: string[];
    falseClaims: string[];
    missingCaveats: string[];
  };
  golden: GoldenResult;
  claude?: FactCheck["issues"];
  local?: { checked: number; flagged: ClaimVerdict[] };
  match?: { caught: number; locatable: number; missed: string[]; extraFlags: string[] };
};

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9$%.,]+/g) ?? []);

/** The draft sentences a Claude issue is about (handles both single- and multi-sentence claims). */
function sentencesFor(claim: string, sentences: string[]): string[] {
  const w = words(claim);
  return sentences.filter((s) => {
    if (s.includes(claim) || claim.includes(s)) return true;
    const sw = words(s);
    let shared = 0;
    for (const x of w) if (sw.has(x)) shared++;
    return (w.size > 0 && shared / w.size >= 0.6) || (sw.size > 0 && shared / sw.size >= 0.6);
  });
}

function compare(
  draft: string,
  issues: FactCheck["issues"],
  flagged: ClaimVerdict[],
): NonNullable<Row["match"]> {
  const sentences = splitClaims(draft).map((c) => c.text);
  const flaggedText = new Set(flagged.map((f) => f.text));
  let caught = 0;
  let locatable = 0;
  const missed: string[] = [];
  const explained = new Set<string>();
  for (const issue of issues) {
    const where = [
      ...new Set([
        ...sentencesFor(issue.claim, sentences),
        ...sentencesFor(issue.problem, sentences),
      ]),
    ];
    if (!where.length) continue;
    locatable++;
    where.forEach((s) => explained.add(s));
    if (where.some((s) => flaggedText.has(s))) caught++;
    else missed.push(`${issue.claim} → ${issue.problem}`);
  }
  const extraFlags = flagged
    .filter((f) => !explained.has(f.text))
    .map((f) => `${f.text} → ${f.problem ?? f.verdict}`);
  return { caught, locatable, missed, extraFlags };
}

const args = process.argv.slice(2);
const agentOnly = args.includes("--agent-only");
const useClaude = args.includes("--claude");
const picked = args.filter((a) => /^\d+$/.test(a)).map(Number);
// --suite users: the donor / investor / visitor questions (#101+); --suite all: both sets.
const suite = args[args.indexOf("--suite") + 1] ?? "core";
const specs = args.includes("--suite")
  ? suite === "all"
    ? [...GOLDEN_QUESTIONS, ...USER_QUESTIONS]
    : USER_QUESTIONS
  : picked.some((n) => n > 100)
    ? [...GOLDEN_QUESTIONS, ...USER_QUESTIONS]
    : GOLDEN_QUESTIONS;
const todo = specs.filter(({ n }) => !picked.length || picked.includes(n));

const recheckIdx = args.indexOf("--recheck");
const recheckFile = recheckIdx >= 0 ? args[recheckIdx + 1] : undefined;
const rows: Row[] = [];
// Results are saved after every question, so a stopped run keeps what it finished.
await mkdir(`${DATA_DIR}/eval`, { recursive: true });
const tag =
  (useClaude ? "-claude" : agentOnly ? "-agent" : "-local") +
  `-${localModelName.replace(/[^a-z0-9.]+/gi, "_")}`;
const file = `${DATA_DIR}/eval/${new Date().toISOString().replace(/[:.]/g, "-")}${tag}.json`;
const save = () => Bun.write(file, `${JSON.stringify(rows, null, 2)}\n`);

if (recheckFile) {
  const saved = (await Bun.file(recheckFile).json()) as Row[];
  for (const r of saved.filter(({ n }) => !picked.length || picked.includes(n))) {
    const started = Date.now();
    const local = await localCheck(r.draft, r.toolOutputs);
    const match = r.claude ? compare(r.draft, r.claude, local.flagged) : undefined;
    const row: Row = { ...r, local, match, seconds: Math.round((Date.now() - started) / 1000) };
    rows.push(row);
    await save();
    console.info(
      `#${r.n} ${row.seconds}s  local flagged ${local.flagged.length}/${local.checked}` +
        (match
          ? `  caught ${match.caught}/${match.locatable}  extra ${match.extraFlags.length}`
          : ""),
    );
  }
}

for (const spec of recheckFile ? [] : todo) {
  const started = Date.now();
  try {
    const { draft, toolOutputs, toolCalls } = await draftAnswer(spec.question);
    const v = verifyAnswer(draft, toolOutputs);
    const golden = checkGolden(spec, draft, v, toolCalls);
    const [claude, local] = await Promise.all([
      useClaude
        ? factCheckAnswer({
            question: spec.question,
            answer: draft,
            toolOutputs,
            numberProblems: [],
          })
        : Promise.resolve(undefined),
      agentOnly ? Promise.resolve(undefined) : localCheck(draft, toolOutputs),
    ]);
    const match = claude && local ? compare(draft, claude.issues, local.flagged) : undefined;
    const row: Row = {
      n: spec.n,
      question: spec.question,
      seconds: Math.round((Date.now() - started) / 1000),
      toolCalls,
      toolOutputs,
      draft,
      numberCheck: {
        unverifiedNumbers: v.unverifiedNumbers,
        unverifiedCitations: v.unverifiedCitations,
        falseClaims: v.falseClaims,
        missingCaveats: v.missingCaveats,
      },
      golden,
      claude: claude?.issues,
      local,
      match,
    };
    rows.push(row);
    await save();
    console.info(
      `#${spec.n} ${row.seconds}s  golden ${golden.passed ? "PASS" : `FAIL(${golden.failures.length})`}` +
        (local ? `  local flagged ${local.flagged.length}/${local.checked}` : "") +
        (claude ? `  Claude issues ${claude.issues.length}` : "") +
        (match
          ? `  caught ${match.caught}/${match.locatable}  extra ${match.extraFlags.length}`
          : "") +
        `  | ${spec.question}`,
    );
    if (!golden.passed) console.info(`   ↳ ${golden.failures.join(" | ")}`);
  } catch (error) {
    console.error(`#${spec.n} FAILED ${error instanceof Error ? error.message : String(error)}`);
  }
}

const sum = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
const goldenPassed = rows.filter((r) => r.golden.passed).length;
const avgSec = rows.length ? Math.round(sum((r) => r.seconds) / rows.length) : 0;
console.info(
  `\nModel: ${chatModelLabel}\nGolden (100% local): ${goldenPassed}/${rows.length} passed | avg ${avgSec}s/q | ` +
    `${sum((r) => r.numberCheck.unverifiedNumbers.length)} unverified numbers, ` +
    `${sum((r) => r.numberCheck.unverifiedCitations.length)} bad citations, ` +
    `${sum((r) => r.numberCheck.missingCaveats.length)} missing caveats.`,
);
if (useClaude) {
  const issues = sum((r) => r.claude?.length ?? 0);
  const caught = sum((r) => r.match?.caught ?? 0);
  const locatable = sum((r) => r.match?.locatable ?? 0);
  const extra = sum((r) => r.match?.extraFlags.length ?? 0);
  console.info(
    `Claude ref: ${issues} issues (${(issues / Math.max(rows.length, 1)).toFixed(1)}/q); ` +
      `local caught ${caught}/${locatable} (${locatable ? Math.round((caught / locatable) * 100) : 0}%), extra ${extra}.`,
  );
}

await save();
console.info(`Details: ${file}`);
await sql.close();
