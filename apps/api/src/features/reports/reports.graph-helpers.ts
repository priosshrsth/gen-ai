import { answerNumbers, CITATION_BLOCK } from "./numbers";
import { HumanMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";

import { verifyAnswer, type Verification } from "./verify-answer";

// Pure helpers for the LangGraph report agent harness: turn-scoped tool output extraction,
// deterministic caveat reminders injected right before synthesis, and verification feedback.

/** Tool outputs produced during the current turn (since the last real user message). */
export function currentTurnToolOutputs(messages: BaseMessage[]): string[] {
  let start = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (HumanMessage.isInstance(m) && !isVerifyFeedback(m)) {
      start = i + 1;
      break;
    }
  }
  const out: string[] = [];
  for (let i = start; i < messages.length; i++) {
    const m = messages[i];
    if (ToolMessage.isInstance(m)) {
      out.push(typeof m.content === "string" ? m.content : JSON.stringify(m.content));
    }
  }
  return out;
}

export const VERIFY_TAG = "[Verification check";
export const isVerifyFeedback = (m: BaseMessage) =>
  HumanMessage.isInstance(m) && typeof m.content === "string" && m.content.startsWith(VERIFY_TAG);

/** Builds a concise, deterministic caveat reminder from this turn's tool outputs. */
export function caveatReminder(toolOutputs: string[]): string | null {
  if (!toolOutputs.length) return null;
  const joined = toolOutputs.join("\n");
  const cues: string[] = [];
  if (joined.includes("FINANCIAL STATEMENTS —")) {
    cues.push("State that the financial statements are condensed and unaudited.");
  }
  const restated = [
    ...new Set([...joined.matchAll(/\b(\d{4}) was restated\b/gi)].map((m) => m[1])),
  ];
  if (restated.length) {
    cues.push(
      `Restated financial years in results (${restated.join(", ")}): if you quote any of those years, note the restatement and both printed figures for differing totals.`,
    );
  }
  const missing = joined.match(/MISSING YEARS[^:\n]*:\s*([^\n]+)/);
  if (missing?.[1]) {
    cues.push(
      `No financial statements exist for: ${missing[1].trim()}. State this explicitly if asked.`,
    );
  }
  if (joined.includes("CUMULATIVE:")) {
    cues.push(
      "Some figures are CUMULATIVE (multi-year totals) — never present them as single-year amounts.",
    );
  }
  if (joined.includes("NOT TPWF money") || joined.includes("COMBINED TPWF+others")) {
    cues.push(
      "Some figures are NOT solely TPWF's money — explicitly attribute whose money they are.",
    );
  }
  if (joined.includes("Other report [")) {
    cues.push(
      "Where 'Other report' lines show a different number for the same fact, mention both.",
    );
  }
  return cues.length
    ? `Required caveats for this turn's tool results:\n${cues.map((c) => `- ${c}`).join("\n")}`
    : null;
}

export function formatVerifyProblems(v: Verification): string[] {
  return [
    ...v.unverifiedNumbers.map((n) => `Number not in tool results: ${n}`),
    ...v.unverifiedCitations.map((c) => `Invalid citation: ${c}`),
    ...v.falseClaims.map((c) => `False claim: answer ${c}`),
    ...v.missingCaveats.map((c) => `Missing caveat: answer ${c}`),
  ];
}

export function verifyFeedbackMessage(problems: string[], noToolsCalled = false): HumanMessage {
  const toolHint = noToolsCalled
    ? `You answered WITHOUT calling any tools. Call \`get_financials\`, \`find_figures\`, or \`search_reports\` RIGHT NOW before writing your answer — never answer from memory.\n\n`
    : `Use \`get_page\` or \`calculate\` if you need to verify a page or number, then reply with the complete corrected answer only: answer the user's question, and don't mention this check, the tools or the citation format.`;
  return new HumanMessage(
    `${VERIFY_TAG} — fix before answering]\n` +
      `An automated check found these issues in your draft:\n` +
      `${problems.map((p) => `- ${p}`).join("\n")}\n\n` +
      toolHint,
  );
}

export function runDeterministicVerify(draft: string, toolOutputs: string[]): string[] {
  if (!draft.trim()) return [];
  const problems = formatVerifyProblems(verifyAnswer(draft, toolOutputs));
  // Figures with no citation at all: nothing for the reader (or the cite check) to follow.
  const example = toolOutputs.join(" ").match(/\d{4} annual report, p\. \d+/)?.[0];
  if (example && !draft.match(CITATION_BLOCK) && answerNumbers(draft).some((n) => !n.plain)) {
    problems.push(
      `The answer gives figures but no citations: put each figure's citation from the tool results after it, like [${example}]`,
    );
  }
  if (
    !toolOutputs.length &&
    !problems.length &&
    /\b(?:199\d|20[0-2]\d|tpwf|report)\b/i.test(draft)
  ) {
    problems.push("No tools were called to verify this answer against the report database");
  }
  return problems;
}
