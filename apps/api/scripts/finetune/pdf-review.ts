// Step 4 (after finetune:dataset): Claude reads each kept training answer next to the PDF pages
// it cites and lists any statement those pages don't support. The automatic checks cover the
// numbers; this covers the words ("bought with The Nature Conservancy", "paid for a boat ramp").
//
//   bun run finetune:pdf-review [--jobs 4]
//   bun run finetune:pdf-review --via opencode:deepseek/deepseek-v4-pro   (any `opencode models` id)
//   bun run finetune:pdf-review --only id1,id2 --out /tmp/x.jsonl          (try a reviewer on a few)
//
// Writes data/tpwf/finetune/pdf-review.jsonl ({id, problems}), resumable: answers already
// reviewed are skipped. finetune:dataset then drops every answer with a problem.
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { extractCites } from "#src/features/reports/local-check.evidence";

import { pdfPages } from "#scripts/reports/pdf-text";
import { runClaude } from "./claude-cli";
import { OUT_DIR } from "./paths";

const args = process.argv.slice(2);
const JOBS = Number(args[args.indexOf("--jobs") + 1] ?? 4) || 4;
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
// "claude" (Sonnet through `claude -p`) or "opencode:<provider/model>" (through `opencode run`).
const VIA = opt("--via") ?? "claude";
const ONLY = opt("--only")?.split(",");
const MAX_PAGE_CHARS = 40_000; // the pages an answer typically cites; keeps each review small
const OUT = opt("--out") ?? join(OUT_DIR, "pdf-review.jsonl");

export type Problem = { claim: string; why: string; severity?: "wrong" | "minor" };
export type Review = { id: string; problems: Problem[]; error?: string; v?: number; by?: string };

// Reviews from an earlier version of the reviewer prompt are redone.
const VERSION = 3;
/** The problems that drop an answer: wrong statements, not wording nits. */
export const blocking = (r: Review) => r.problems.filter((p) => p.severity !== "minor");

const REVIEWER = `You check an answer about the Texas Parks and Wildlife Foundation (TPWF) against the
pages of its annual reports that the answer cites. List every statement the cited pages do NOT
support: a wrong fact, a wrong attribution (who did, paid for or received something), a cause or
purpose the pages don't state, a wrong year, or a statement cited to a page that doesn't contain it.

Don't list:
- caveats and limits ("the statements are unaudited", "the reports don't say X", "not a complete total");
- the required caveat that the statements are condensed and unaudited (true of every statement
  these reports print, whatever the page says about audited figures being available elsewhere);
- references to a chart or table "above": the app draws its own chart from these figures;
- plain-language glosses of a printed label ("Development (fundraising)", "Management and General
  (administration)");
- statements about which reports, years or statements exist ("there is no statement for 2012"): they
  come from a database index, not from these pages;
- totals, averages, differences or percentages computed from figures printed on the cited pages;
- harmless wording or rounding ("$19.2 million" for $19,206,000);
- statements without a citation that only introduce or summarize what is cited elsewhere.

Mark each problem's severity: "wrong" when a reader would come away believing something false or
unsupported (a wrong fact, number, year, attribution or quote, an invented cause or link, or a
judgment the pages don't make, such as "investments had a good year" or "a strong result"); "minor"
for wording that is close to the page and not misleading. Don't list what is merely phrased
differently from the page.

Restatement notes ("a later report printed different numbers…") come from comparing two reports'
statements, not from the cited page saying "restated": judge only whether the figures given are on
the cited pages.

Reply with a JSON array, [] when everything is supported, else
[{"claim": "<the statement>", "why": "<what the page actually says>", "severity": "wrong" | "minor"}],
and nothing else.`;

type Example = { id: string; question: string; answer: string };

async function pagesText(answer: string): Promise<string> {
  const parts: string[] = [];
  for (const cite of new Set(extractCites(answer))) {
    const m = /(\d{4}) annual report, p\. (\d+)/.exec(cite);
    if (!m) continue;
    const pages = await pdfPages(Number(m[1])).catch(() => []);
    const text = pages[Number(m[2]) - 1];
    if (text) parts.push(`=== [${m[1]} annual report, p. ${m[2]}] ===\n${text}`);
  }
  return parts.join("\n\n").slice(0, MAX_PAGE_CHARS);
}

/**
 * The reply's JSON array. Not simply the first "[": the reply may quote citations like
 * "[2014 annual report, p. 8]" before it. The array is "[]" or starts with "[{".
 */
export function problemList(reply: string): Review["problems"] {
  const end = reply.lastIndexOf("]");
  for (const m of reply.matchAll(/\[\s*(?:\{|\])/g)) {
    try {
      const parsed: unknown = JSON.parse(reply.slice(m.index, end + 1));
      if (Array.isArray(parsed)) return parsed as Review["problems"];
    } catch {
      // not this one: try the next candidate
    }
  }
  throw new Error(`no JSON array in: ${reply.slice(0, 200)}`);
}

/**
 * One reply from `opencode run`: the read-only "plan" agent, in an empty folder, so the model
 * can't change files. The prompt goes in as a file: it can be long.
 */
async function runOpencode(model: string, prompt: string, timeoutMs = 300_000): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pdf-review-"));
  try {
    await Bun.write(join(dir, "task.md"), prompt);
    const proc = Bun.spawn(
      [
        "opencode",
        "run",
        "--archived",
        "--agent",
        "plan",
        "-m",
        model,
        "-f",
        "task.md",
        "Do the task in the attached task.md. Reply with the JSON array only.",
      ],
      { cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
    );
    const timer = setTimeout(() => proc.kill(), timeoutMs);
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    clearTimeout(timer);
    if (code !== 0)
      throw new Error(`opencode exited ${code}: ${out.slice(0, 600)} ${err.slice(-600)}`.trim());
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function review(e: Example): Promise<Review> {
  const pages = await pagesText(e.answer);
  if (!pages) return { id: e.id, problems: [] }; // no citations: only caveats or "not covered"
  try {
    const prompt = `${REVIEWER}\n\nQuestion: ${e.question}\n\nAnswer:\n${e.answer}\n\nCited pages (text from the PDFs):\n${pages}`;
    const reply = VIA.startsWith("opencode:")
      ? await runOpencode(VIA.slice("opencode:".length), prompt)
      : await runClaude(["--model", "sonnet", "--tools", "", "--", prompt]);
    return { id: e.id, problems: problemList(reply), v: VERSION, by: VIA };
  } catch (error) {
    return { id: e.id, problems: [], error: String(error).slice(0, 1200) };
  }
}

async function examples(): Promise<Example[]> {
  const out: Example[] = [];
  // Written by finetune:dataset: every answer that passed the automatic checks.
  for (const file of ["checked.jsonl"]) {
    for (const line of (await Bun.file(join(OUT_DIR, file)).text()).split("\n")) {
      if (!line) continue;
      const { messages, id } = JSON.parse(line) as {
        id: string;
        messages: { role: string; content: string }[];
      };
      const question = messages.find((m) => m.role === "user")?.content ?? "";
      out.push({ id, question, answer: messages.at(-1)?.content ?? "" });
    }
  }
  return out;
}

/** Reviews so far, by answer id (the latest wins). */
export async function loadReviews(): Promise<Map<string, Review>> {
  const file = Bun.file(OUT);
  if (!(await file.exists())) return new Map();
  const rows = (await file.text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Review);
  return new Map(rows.map((r) => [r.id, r]));
}

if (import.meta.main) {
  const done = await loadReviews();
  const todo = (await examples()).filter((e) => {
    if (ONLY && !ONLY.includes(e.id)) return false;
    const r = done.get(e.id);
    return !r || r.error || r.v !== VERSION;
  });
  console.log(`${done.size} reviewed, ${todo.length} to go, ${JOBS} at a time`);
  let n = 0;
  let stopped = "";
  const worker = async () => {
    for (let e = todo.shift(); e && !stopped; e = todo.shift()) {
      const r = await review(e);
      // Out of Claude usage: stop instead of failing every remaining answer; rerun later.
      if (
        r.error &&
        /usage limit|rate limit|limit reached|hit your limit|out of (?:usage|credits)|resets? (?:at|in)/i.test(
          r.error,
        )
      ) {
        stopped = r.error.slice(0, 200);
        continue;
      }
      await appendFile(OUT, `${JSON.stringify(r)}\n`);
      n++;
      const status = r.error ? `ERROR ${r.error.slice(0, 80)}` : `${r.problems.length} problem(s)`;
      console.log(`[${n}] ${status} | ${e.question.slice(0, 70)}`);
    }
  };
  await Promise.all(Array.from({ length: JOBS }, worker));
  if (stopped) {
    console.error(`Stopped: Claude usage limit. Run again when it resets.\n${stopped}`);
    process.exitCode = 2;
  }
}
