// Step 3: keep only the teacher traces that pass every check, and write the training files.
//
//   bun run finetune:dataset
//
// Checks: the app's own repairs and checks (numbers, citations, caveats), then pdf-check.ts: every
// exact figure an answer cites must be printed on that page of the original PDF.
// Out (data/tpwf/finetune/): train.jsonl and val.jsonl, one {"messages", "tools"} per line, in the
// OpenAI chat format that Hugging Face chat templates take (apply_chat_template(messages, tools=...));
// rejected.jsonl with the reason for each dropped trace; review.md, a sample to check by hand
// against the PDFs before training.
import { join } from "node:path";

import { fixCitations } from "#src/features/reports/cite-check";
import { agentSystemPrompt } from "#src/features/reports/reports.agent";
import { runDeterministicVerify } from "#src/features/reports/reports.graph-helpers";
import { reportTools } from "#src/features/reports/reports.tool";

import { inputSchema } from "./mcp-server";
import { OUT_DIR } from "./paths";
import { pdfProblems } from "./pdf-check";
import { blocking, loadReviews } from "./pdf-review";
import type { Trace, TraceMessage } from "./teach";

const VAL_SHARE = 0.1;
const REVIEW_SAMPLE = 30;
const META = /\b(?:verification check|automated check|tool results?|citation format)\b|YYYY|mcp__/i;

const tools = reportTools.map((t) => ({
  type: "function",
  function: { name: t.name, description: t.description, parameters: inputSchema(t.name) },
}));

type Verdict = { ok: true; messages: TraceMessage[] } | { ok: false; reason: string };

async function judge(t: Trace): Promise<Verdict> {
  if (t.error) return { ok: false, reason: `teacher error: ${t.error.slice(0, 120)}` };
  const last = t.messages.at(-1);
  if (last?.role !== "assistant" || last.tool_calls?.length || !last.content.trim())
    return { ok: false, reason: "no final answer" };
  const outputs = t.messages.flatMap((m) => (m.role === "tool" ? [m.content] : []));
  if (!outputs.length) return { ok: false, reason: "answered without tools" };
  if (META.test(last.content)) return { ok: false, reason: "talks about tools or checks" };
  // The same repairs and checks the app runs on the local model's answers.
  const answer = fixCitations(last.content, outputs).text;
  const problems = runDeterministicVerify(answer, outputs);
  if (problems.length) return { ok: false, reason: problems.join(" | ") };
  if (/!\[[^\]]*\]\(/.test(answer)) return { ok: false, reason: "inserts an image" };
  // Last: every exact figure it cites must be printed on that page of the original PDF.
  const calculations = t.messages.flatMap((m) =>
    m.role === "tool" && m.name === "calculate" ? [m.content] : [],
  );
  const onPdf = await pdfProblems(answer, outputs, calculations);
  if (onPdf.length) return { ok: false, reason: `PDF: ${onPdf.join(" | ")}` };
  return {
    ok: true,
    messages: [
      { role: "system", content: agentSystemPrompt(outputs) },
      ...t.messages.slice(0, -1),
      { role: "assistant", content: answer },
    ],
  };
}

/** A stable split: the same question always lands in the same file. */
const isVal = (id: string) => Number(Bun.hash(id) % 1000n) / 1000 < VAL_SHARE;

if (import.meta.main) {
  const traces = (await Bun.file(join(OUT_DIR, "traces.jsonl")).text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Trace);
  // A question may have been retried: the last trace wins.
  const latest = [...new Map(traces.map((t) => [t.id, t])).values()];

  // Claude's reading of each answer against its cited PDF pages (finetune:pdf-review), if run.
  const reviews = await loadReviews();
  const train: string[] = [];
  const val: string[] = [];
  const rejected: string[] = [];
  const kept: { t: Trace; messages: TraceMessage[] }[] = [];
  // Every answer that passes the automatic checks, before the PDF review: what finetune:pdf-review
  // reads, so an answer an earlier review dropped is looked at again by a newer one.
  const checked: string[] = [];
  for (const t of latest) {
    const auto = await judge(t);
    if (auto.ok) checked.push(JSON.stringify({ id: t.id, messages: auto.messages }));
    const review = reviews.get(t.id);
    const wrong = review ? blocking(review) : [];
    const v: Verdict =
      auto.ok && wrong.length
        ? {
            ok: false,
            reason: `PDF review: ${wrong.map((p) => `"${p.claim}": ${p.why}`).join(" | ")}`,
          }
        : auto;
    if (!v.ok) {
      rejected.push(JSON.stringify({ id: t.id, question: t.question, reason: v.reason }));
      continue;
    }
    kept.push({ t, messages: v.messages });
    (isVal(t.id) ? val : train).push(JSON.stringify({ id: t.id, messages: v.messages, tools }));
  }

  const review = kept
    .toSorted((a, b) => Number(Bun.hash(a.t.id) % 997n) - Number(Bun.hash(b.t.id) % 997n))
    .slice(0, REVIEW_SAMPLE)
    .map(({ t, messages }) => {
      const answer = messages.at(-1)?.content ?? "";
      return `## ${t.id} (${t.source})\n\n**Q:** ${t.question}\n\n${answer}\n`;
    });

  const lines = (xs: string[]) => (xs.length ? `${xs.join("\n")}\n` : "");
  await Bun.write(join(OUT_DIR, "train.jsonl"), lines(train));
  await Bun.write(join(OUT_DIR, "val.jsonl"), lines(val));
  await Bun.write(join(OUT_DIR, "rejected.jsonl"), lines(rejected));
  await Bun.write(join(OUT_DIR, "checked.jsonl"), lines(checked));
  await Bun.write(
    join(OUT_DIR, "review.md"),
    `# Spot-check before training\n\nCheck each answer against the PDFs.\n\n${review.join("\n")}`,
  );
  const bySource = Object.groupBy(kept, (k) => k.t.source);
  console.log(
    `${latest.length} traces → kept ${kept.length} (train ${train.length}, val ${val.length}), rejected ${rejected.length}`,
  );
  console.log(
    "kept by source:",
    Object.fromEntries(Object.entries(bySource).map(([k, v]) => [k, v?.length])),
  );
  console.log(`Files in ${OUT_DIR}: train.jsonl, val.jsonl, rejected.jsonl, review.md`);
}
