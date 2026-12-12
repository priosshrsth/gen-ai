// Compares two saved evaluation runs question by question: golden pass/fail, time, and failures.
//   bun run reports:eval-compare <before.json> <after.json>
type Row = {
  n: number;
  question: string;
  seconds: number;
  golden: { passed: boolean; failures: string[] };
};

const [beforePath, afterPath] = process.argv.slice(2);
if (!beforePath || !afterPath) {
  console.error("usage: bun run reports:eval-compare <before.json> <after.json>");
  process.exit(1);
}
const load = async (p: string) =>
  new Map(((await Bun.file(p).json()) as Row[]).map((r) => [r.n, r]));
const [before, after] = await Promise.all([load(beforePath), load(afterPath)]);

const mark = (r?: Row) => (!r ? "  –  " : r.golden.passed ? "PASS " : "FAIL ");
let fixed = 0;
let broke = 0;
for (const n of [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b)) {
  const b = before.get(n);
  const a = after.get(n);
  if (b && a && !b.golden.passed && a.golden.passed) fixed++;
  if (b && a && b.golden.passed && !a.golden.passed) broke++;
  const change =
    b && a && b.golden.passed !== a.golden.passed ? (a.golden.passed ? " ↑" : " ↓") : "  ";
  console.info(
    `#${String(n).padEnd(3)} ${mark(b)}→ ${mark(a)}${change} ${String(b?.seconds ?? "").padStart(4)}s → ${String(a?.seconds ?? "").padStart(4)}s  ${(a ?? b)?.question.slice(0, 70)}`,
  );
  if (a && !a.golden.passed) console.info(`      now: ${a.golden.failures.join(" | ")}`);
}
const passed = (m: Map<number, Row>) => [...m.values()].filter((r) => r.golden.passed).length;
const avg = (m: Map<number, Row>) =>
  Math.round([...m.values()].reduce((s, r) => s + r.seconds, 0) / Math.max(m.size, 1));
console.info(
  `\nBefore ${passed(before)}/${before.size} (avg ${avg(before)}s) → after ${passed(after)}/${after.size} (avg ${avg(after)}s): ${fixed} fixed, ${broke} broke.`,
);
