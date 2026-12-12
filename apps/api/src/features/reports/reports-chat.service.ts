import { toBaseMessages, toUIMessageStream } from "@ai-sdk/langchain";
import { HumanMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";
import { validateUIMessages, type UIMessage, type UIMessageChunk } from "ai";

import { appConfig } from "#src/config/app.config";
import { factCheckAnswer, type FactCheck, type FactCheckInput } from "./fact-check.service";
import {
  claimKey,
  localCheck,
  markFlagged,
  needsCheck,
  splitClaims,
  type ClaimVerdict,
} from "./local-check.service";
import {
  checkNote,
  repairFlaggedClaims,
  reviseAnswer,
  type LocalCheckResult,
} from "./reports-chat.repair";
import { attachCharts } from "./reports-charts.stream";
import { reportsAgent } from "./reports.agent";
import { fixCitations } from "./cite-check";
import { verifyAnswer, type Verification } from "./verify-answer";

export type { LocalCheckResult };

// Streams the LangGraph report agent to `useChat`, holding final text until local checks pass:
//   1. Prior turns' bulky tool outputs are compacted to stay inside the local 32k context window.
//   2. The graph verifies numbers, citations, and caveats in-loop (with 1 tool-assisted retry).
//   3. Batched local claim-by-claim checking + targeted repair verify details before streaming.

export const RECURSION_LIMIT = 25;
const COMPACT_STUB = "[earlier turn tool output omitted — re-call tool if needed]";

/** Replaces bulky ToolMessage outputs from earlier turns so multi-turn chats don't overflow 32k. */
export function compactHistory(messages: BaseMessage[]): BaseMessage[] {
  let lastHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (HumanMessage.isInstance(messages[i])) {
      lastHumanIdx = i;
      break;
    }
  }
  if (lastHumanIdx <= 0) return messages;
  return messages.map((m, i) =>
    i < lastHumanIdx && ToolMessage.isInstance(m)
      ? new ToolMessage({ content: COMPACT_STUB, tool_call_id: m.tool_call_id, name: m.name })
      : m,
  );
}

export async function streamReportsChat({
  messages,
  signal,
}: {
  messages: unknown[];
  signal?: AbortSignal;
}): Promise<ReadableStream<UIMessageChunk>> {
  const uiMessages = await validateUIMessages({ messages });
  const baseMessages = compactHistory(await toBaseMessages(uiMessages));
  const stream = await reportsAgent.stream(
    { messages: baseMessages },
    { signal, streamMode: ["values", "messages"], recursionLimit: RECURSION_LIMIT },
  );
  const question = lastUserText(uiMessages);
  return toUIMessageStream(stream)
    .pipeThrough(attachCharts(question))
    .pipeThrough(
      holdAndCheckAnswer(
        question,
        {
          checker: appConfig.reportsFactCheck.checker,
          factCheck: factCheckAnswer,
          localCheck: (answer, outputs, skip) => localCheck(answer, outputs, signal, skip),
          revise: (draft, problems, toolOutputs) =>
            reviseAnswer({ question, draft, problems: problemList(problems), toolOutputs, signal }),
          repairClaims: (draft, flagged, toolOutputs) =>
            repairFlaggedClaims({ question, draft, flagged, toolOutputs, signal }),
        },
        signal,
      ),
    );
}

type Revise = (draft: string, problems: Verification, toolOutputs: string[]) => Promise<string>;
type RepairClaims = (
  draft: string,
  flagged: ClaimVerdict[],
  toolOutputs: string[],
) => Promise<string>;

export type CheckDeps = {
  checker: "claude" | "local";
  factCheck: (input: FactCheckInput) => Promise<FactCheck>;
  localCheck: (
    answer: string,
    toolOutputs: string[],
    skipSupported?: Set<string>,
  ) => Promise<LocalCheckResult>;
  revise: Revise;
  repairClaims?: RepairClaims;
};

const DRAFT_INTERVAL_MS = 120;

export function holdAndCheckAnswer(
  question: string,
  deps: CheckDeps,
  signal?: AbortSignal,
): TransformStream<UIMessageChunk, UIMessageChunk> {
  const toolOutputs: string[] = [];
  let answer = "";
  let failed = false;
  let lastDraftAt = 0;
  // The unchecked draft, live, in its own part (same id: each update replaces the last).
  const sendDraft = (
    controller: TransformStreamDefaultController<UIMessageChunk>,
    text: string,
    state: "writing" | "checking" | "done",
  ) => {
    lastDraftAt = Date.now();
    controller.enqueue({ type: "data-draft", id: "draft", data: { text, state } });
  };
  return new TransformStream({
    async transform(chunk, controller) {
      switch (chunk.type) {
        case "tool-output-available":
          toolOutputs.push(
            typeof chunk.output === "string" ? chunk.output : JSON.stringify(chunk.output),
          );
          answer = "";
          break;
        case "text-delta":
          answer += chunk.delta;
          if (Date.now() - lastDraftAt > DRAFT_INTERVAL_MS)
            sendDraft(controller, answer, "writing");
          return;
        case "text-start":
          answer = ""; // discard any earlier pre-retry draft from the in-graph verify loop
          sendDraft(controller, "", "writing");
          return;
        case "text-end":
          sendDraft(controller, answer, "checking");
          return;
        case "error":
        case "abort":
          failed = true;
          break;
        case "finish":
          if (!failed && answer.trim()) {
            const text = await checkAnswer(
              { question, draft: answer.trim(), toolOutputs, signal },
              deps,
            );
            sendDraft(controller, "", "done");
            const id = "answer";
            controller.enqueue({ type: "text-start", id });
            controller.enqueue({ type: "text-delta", id, delta: text });
            controller.enqueue({ type: "text-end", id });
          }
          break;
      }
      controller.enqueue(chunk);
    },
  });
}

const problemList = (v: Verification) => [
  ...v.unverifiedNumbers.map((n) => `number not in the tool results: ${n}`),
  ...v.unverifiedCitations.map((c) => `citation problem: ${c}`),
  ...v.falseClaims.map((c) => `false claim: the answer ${c}`),
  ...(v.missingCaveats ?? []).map((c) => `missing caveat: the answer ${c}`),
];

export async function checkAnswer(
  raw: { question: string; draft: string; toolOutputs: string[]; signal?: AbortSignal },
  deps: CheckDeps,
): Promise<string> {
  const { text, moved } = fixCitations(raw.draft, raw.toolOutputs); // misplaced citations
  if (moved.length) log(`citations moved: ${moved.map((m) => `${m.from} → ${m.to}`).join(", ")}`);
  const input = { ...raw, draft: text };
  if (deps.checker === "claude") {
    try {
      return await claudeChecked(input, deps);
    } catch (error) {
      log(`Claude fact-check failed, using the local check: ${String(error)}`);
    }
  }
  return localChecked(input, deps);
}

async function claudeChecked(
  { question, draft, toolOutputs, signal }: Parameters<typeof checkAnswer>[0],
  deps: CheckDeps,
): Promise<string> {
  const first = verifyAnswer(draft, toolOutputs);
  const started = Date.now();
  const fc = await deps.factCheck({
    question,
    answer: draft,
    toolOutputs,
    numberProblems: problemList(first),
    signal,
  });
  const corrected = fc.corrected.trim() || draft;
  const final = verifyAnswer(corrected, toolOutputs);
  log(
    `Claude fact-check ${seconds(started)}s: ${fc.issues.length} issue(s); ${problemCount(final)} unverified after`,
  );
  return corrected + checkNote(final, { claudeFixed: fc.issues.length });
}

async function tryRepair(
  state: { text: string; v: Verification; local: LocalCheckResult },
  toolOutputs: string[],
  deps: CheckDeps,
): Promise<{ text: string; v: Verification; local: LocalCheckResult; fixed: number }> {
  if (!state.local.flagged.length || !deps.repairClaims) return { ...state, fixed: 0 };
  const repair = deps.repairClaims;
  const candidate = await safeCall(
    () => repair(state.text, state.local.flagged, toolOutputs),
    state.text,
  );
  if (candidate === state.text) return { ...state, fixed: 0 };
  const candV = verifyAnswer(candidate, toolOutputs);
  if (problemCount(candV) > problemCount(state.v)) return { ...state, fixed: 0 };
  const flaggedKeys = new Set(state.local.flagged.map(claimKey));
  const supportedKeys = new Set(
    splitClaims(state.text)
      .filter(needsCheck)
      .map(claimKey)
      .filter((k) => !flaggedKeys.has(k)),
  );
  const recheck = await deps.localCheck(candidate, toolOutputs, supportedKeys);
  if (recheck.flagged.length >= state.local.flagged.length) return { ...state, fixed: 0 };
  return {
    text: candidate,
    v: candV,
    local: recheck,
    fixed: state.local.flagged.length - recheck.flagged.length,
  };
}

async function localChecked(
  { draft, toolOutputs }: Parameters<typeof checkAnswer>[0],
  deps: CheckDeps,
): Promise<string> {
  const first = verifyAnswer(draft, toolOutputs);
  const revised = isClean(first)
    ? draft
    : await safeCall(() => deps.revise(draft, first, toolOutputs), draft);
  const second = verifyAnswer(revised, toolOutputs);
  const base =
    problemCount(second) <= problemCount(first)
      ? { text: revised, v: second }
      : { text: draft, v: first };

  const started = Date.now();
  try {
    const initial = await deps.localCheck(base.text, toolOutputs);
    const result = await tryRepair({ ...base, local: initial }, toolOutputs, deps);
    log(
      `local check ${seconds(started)}s: ${result.local.flagged.length} of ${result.local.checked} claims flagged` +
        (result.fixed ? ` (${result.fixed} repaired locally)` : ""),
    );
    return (
      markFlagged(result.text, result.local.flagged) +
      checkNote(result.v, { local: result.local, localFixed: result.fixed })
    );
  } catch (error) {
    log(`local check failed: ${error instanceof Error ? error.message : String(error)}`);
    return base.text + checkNote(base.v, { noFactCheck: true });
  }
}

const seconds = (since: number) => Math.round((Date.now() - since) / 1000);

async function safeCall(fn: () => Promise<string>, fallback: string): Promise<string> {
  try {
    return (await fn()).trim() || fallback;
  } catch {
    return fallback;
  }
}

const isClean = (v: Verification) => problemCount(v) === 0;
const problemCount = (v: Verification) =>
  v.unverifiedNumbers.length +
  v.unverifiedCitations.length +
  v.falseClaims.length +
  (v.missingCaveats?.length ?? 0);

function lastUserText(messages: UIMessage[]): string {
  const last = messages.findLast((m) => m.role === "user");
  return last?.parts.map((p) => (p.type === "text" ? p.text : "")).join("") ?? "";
}

// eslint-disable-next-line no-console
const log = (message: string) => console.info(`[reports] ${message}`);
