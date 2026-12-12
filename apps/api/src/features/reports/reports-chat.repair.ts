import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import { reportsModel } from "#src/llm/model";
import { evidenceFor, indexToolOutputs, type ClaimVerdict } from "./local-check.service";
import { verificationNote, type Verification } from "./verify-answer";

// Revision, targeted local claim repair, and user-facing check notes for reports-chat.service.ts.

export type LocalCheckResult = { checked: number; flagged: ClaimVerdict[] };

export type FactCheckOutcome = {
  claudeFixed?: number;
  local?: LocalCheckResult;
  localFixed?: number;
  noFactCheck?: boolean;
};

const REVISE_PROMPT = `You fix specific verified issues in a draft answer about the Texas Parks and Wildlife Foundation's annual reports.

Rules:
- Fix ONLY the listed problems. Keep every correct statement, structure, and tone intact.
- Every number must come from the provided source records (copied verbatim or rounded cleanly, e.g. $19.2 million for 19,205,805).
- Every citation must be a verbatim [YYYY annual report, p. N] string from the sources; put each citation in its own brackets and never use square brackets for anything else.
- Remove or narrow any detail the source records don't state (wrong program attribution, cumulative figure stated as a single year, invented purpose).
- Keep required caveats: condensed/unaudited statements, restated years, missing years, "amounts the reports mention", cumulative/approximate flags.

Reply with the corrected answer only, no preamble.`;

export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((p: unknown) => (p && typeof p === "object" && "text" in p ? String(p.text) : ""))
      .join("");
  return "";
}

export async function reviseAnswer(input: {
  question: string;
  draft: string;
  problems: string[];
  toolOutputs: string[];
  signal?: AbortSignal;
}): Promise<string> {
  const reply = await reportsModel.invoke(
    [
      new SystemMessage(REVISE_PROMPT),
      new HumanMessage(
        `Question:\n${input.question}\n\nSource records:\n${input.toolOutputs.join("\n\n")}\n\n` +
          `Draft answer:\n${input.draft}\n\nProblems to fix:\n${input.problems.map((p) => `- ${p}`).join("\n")}`,
      ),
    ],
    { signal: input.signal },
  );
  return textOf(reply.content);
}

export async function repairFlaggedClaims(input: {
  question: string;
  draft: string;
  flagged: ClaimVerdict[];
  toolOutputs: string[];
  signal?: AbortSignal;
}): Promise<string> {
  const index = indexToolOutputs(input.toolOutputs);
  const relevant = [...new Set(input.flagged.map((f) => evidenceFor(f, index)).filter(Boolean))];
  const problems = input.flagged.map((f) => `"${f.text}" → ${f.problem ?? f.verdict}`);
  return reviseAnswer({
    question: input.question,
    draft: input.draft,
    problems,
    toolOutputs: relevant.length ? relevant : input.toolOutputs,
    signal: input.signal,
  });
}

export function checkNote(v: Verification, fc: FactCheckOutcome): string {
  const lines = [verificationNote(v).replace(/^\n\n---\n/, "")].filter(Boolean);
  if (fc.noFactCheck)
    lines.push(
      "⚠️ **Fact-check unavailable:** the statements in this answer were not independently checked; only its numbers and citations were. Verify important claims in the cited pages.",
    );
  else if (fc.local) lines.push(localNote(fc.local, fc.localFixed ?? 0));
  else if (fc.claudeFixed)
    lines.push(
      `🔎 **Fact-check:** ${fc.claudeFixed} statement${fc.claudeFixed === 1 ? " was" : "s were"} corrected against the report data before this answer was shown.`,
    );
  else lines.push("🔎 **Fact-check:** every statement is supported by the report data.");
  return `\n\n---\n${lines.join("\n\n")}`;
}

function localNote({ checked, flagged }: LocalCheckResult, fixed: number): string {
  const fixedNote = fixed
    ? ` (${fixed} statement${fixed === 1 ? " was" : "s were"} corrected before showing)`
    : "";
  if (!flagged.length)
    return `🔎 **Fact-check (local model):** all ${checked} statements with numbers or citations are supported by the records they cite${fixedNote}.`;
  const items = flagged.map((f) => {
    const what =
      f.verdict === "partial"
        ? "goes beyond its source"
        : f.verdict === "no_source"
          ? "no source found"
          : "not supported";
    return `- ⚠️ “${f.text.length > 120 ? `${f.text.slice(0, 117)}…` : f.text}”: ${what}${f.problem ? `. ${f.problem}` : ""}`;
  });
  return [
    `⚠️ **Fact-check (local model):** ${flagged.length} of ${checked} statements could not be confirmed against the records they cite${fixedNote}. Treat them as unverified:`,
    ...items,
  ].join("\n");
}
