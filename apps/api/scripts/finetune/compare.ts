// Compares our local agent with the teacher (Claude Sonnet, same tools and prompt) on the
// held-out teacher questions (val.jsonl): a second eval set, and a ceiling to measure against.
//   bun run finetune:compare [limit]
//
// Deterministic, no judge model:
// - coverage: the teacher's precise figures (already verified against the tool outputs when the
//   dataset was built) that our answer also states, within its rounding;
// - unsupported: numbers in our answer that no tool output supports (verifyAnswer);
// - "not in the reports": whether both answers say the reports don't have it.
import { join } from "node:path";

import { fixCitations } from "#src/features/reports/cite-check";
import { answerNumbers } from "#src/features/reports/numbers";
import { draftAnswer } from "#src/features/reports/reports-draft";
import { verifyAnswer } from "#src/features/reports/verify-answer";
import { OUT_DIR } from "./paths";

type Message = { role: string; content: string | null };
const limit = Number(process.argv[2] ?? 55);
const examples = (await Bun.file(join(OUT_DIR, "val.jsonl")).text())
  .split("\n")
  .filter(Boolean)
  .map((l) => (JSON.parse(l) as { messages: Message[] }).messages)
  .slice(0, limit);

const NOT_THERE =
  /\b(?:not (?:in|stated|reported|available|included|broken down|given)|(?:don't|doesn't|do not|does not) (?:say|state|include|report|break|give|list)|no (?:data|information|figure|record))\b/i;

/** Precise figures in an answer (not years, small counts or list numbers). */
const figures = (text: string) => answerNumbers(text).filter((n) => !n.plain);

/** Does `answer` state `value` (to its own rounding, e.g. "$27.7 million" for 27,699,401)? */
function states(answer: string, value: number, percent: boolean): boolean {
  return figures(answer).some(
    (n) =>
      n.percent === percent &&
      Math.abs(Math.abs(n.value) - Math.abs(value)) <=
        Math.max(n.tolerance, Math.abs(value) * 0.005),
  );
}

type Row = {
  question: string;
  coverage: { stated: number; of: number };
  unsupported: string[];
  teacherSaysNotThere: boolean;
  oursSaysNotThere: boolean;
  seconds: number;
  ours: string;
  teacher: string;
};
const rows: Row[] = [];
const file = join(
  OUT_DIR,
  `../eval/teacher-compare-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
);

for (const [i, messages] of examples.entries()) {
  const question = messages.find((m) => m.role === "user")?.content ?? "";
  const teacher = messages.findLast((m) => m.role === "assistant" && m.content)?.content ?? "";
  const started = performance.now();
  const { draft, toolOutputs } = await draftAnswer(question);
  const ours = fixCitations(draft, toolOutputs).text;
  const wanted = figures(teacher);
  const row: Row = {
    question,
    coverage: {
      stated: wanted.filter((n) => states(ours, n.value, n.percent)).length,
      of: wanted.length,
    },
    unsupported: verifyAnswer(ours, toolOutputs).unverifiedNumbers,
    teacherSaysNotThere: NOT_THERE.test(teacher),
    oursSaysNotThere: NOT_THERE.test(ours),
    seconds: Math.round((performance.now() - started) / 100) / 10,
    ours,
    teacher,
  };
  rows.push(row);
  await Bun.write(file, `${JSON.stringify(rows, null, 2)}\n`); // saved as it goes
  console.info(
    `${i + 1}/${examples.length} figures ${row.coverage.stated}/${row.coverage.of}` +
      ` unsupported ${row.unsupported.length} ${row.seconds}s  ${question.slice(0, 70)}`,
  );
}

const sum = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
const stated = sum((r) => r.coverage.stated);
const of = sum((r) => r.coverage.of);
const disagree = rows.filter((r) => r.teacherSaysNotThere !== r.oursSaysNotThere).length;
console.info(
  [
    `\n${rows.length} questions. Teacher's figures we also state: ${stated}/${of} (${((stated / Math.max(of, 1)) * 100).toFixed(0)}%).`,
    `Answers with unsupported numbers: ${rows.filter((r) => r.unsupported.length).length}.`,
    `"Not in the reports" disagreements: ${disagree}.`,
    `Average ${(sum((r) => r.seconds) / Math.max(rows.length, 1)).toFixed(1)}s. Saved ${file}`,
  ].join("\n"),
);
process.exit(0);
