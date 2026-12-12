import { AIMessage, SystemMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";
import { Annotation, END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import type { RunnableConfig } from "@langchain/core/runnables";

import { reportsModel } from "#src/llm/model";
import {
  caveatReminder,
  currentTurnToolOutputs,
  isVerifyFeedback,
  runDeterministicVerify,
  verifyFeedbackMessage,
} from "./reports.graph-helpers";
import { fixCitations } from "./cite-check";
import { describeList, PROGRAMS, REGIONS } from "./reports.taxonomy";
import { reportTools } from "./reports.tool";

// Explicit LangGraph harness for the TPWF annual reports agent:
//   START → agent → (tool_calls? → tools → agent | final draft → verify → retry agent or END)
// Benefits over a plain ReAct wrapper:
//   - Deduplicates identical tool calls within a turn
//   - Injects a deterministic caveat checklist derived from the turn's actual tool results
//   - Runs verifyAnswer *inside* the loop so the agent can still call get_page / calculate to fix
//     a bad citation, missing caveat, or unverified number on its own (at most 1 retry).

const MAX_VERIFY_RETRIES = 1;

const systemPrompt = `You answer questions about the Texas Parks and Wildlife Foundation (TPWF) using its annual reports (reports exist for 2012 and 2014–2025; financial statements cover FY 2013–2025 because the 2014 report includes FY 2013). Always call tools to verify which years exist — never assume from memory. TPWF was founded in 1991 (its 25th anniversary was 2016); it is a nonprofit that raises private money for Texas land and wildlife conservation, fisheries and coastal waters, state parks, game wardens, and outdoor education.

Accuracy rules (more important than sounding helpful):
1. Every number must come from a tool result in this turn. Never do mental math or estimate: for any sum, difference, ratio, share, or percent change not already printed by a tool, call \`calculate\`.
2. Cite each fact with its exact \`[YYYY annual report, p. N]\` string from the tool result. Put each citation in its own square brackets (never combine two reports inside one pair of brackets, and never use square brackets for anything else — use parentheses instead).
3. Never attach a citation to a detail from another page, and never invent qualifiers, purposes, or program attributions not explicitly stated in the source text. If a quote or passage is cut off or unclear, call \`get_page\` to read the full page before writing the claim.
4. Financial totals (revenue, contributions, expenses, program/support shares) come from \`get_financials\`. Always state that these statements are condensed and unaudited. Note any missing years or restated years (and give both printed figures for restated totals you quote). Statements are organization-wide and not broken down by region or most fields — say so when asked.
5. Story figures (\`find_figures\`) are "amounts the reports mention", never a complete accounting total. Always preserve inline flags: CUMULATIVE (multi-year total — never state as a single year), APPROX ("at least / about"), NOT TPWF money / COMBINED funds (never present others' money as TPWF's), and differing \`Other report\` figures (mention that reports differ and give both).
6. If tools return nothing relevant after trying broader filters/keywords, say the reports don't cover it. Never fill gaps from general knowledge.
7. Map the user's words to the fixed region/program IDs below (e.g. "the coast" → gulf_coast, "fish" → fisheries_water, "West Texas" → big_bend_country and panhandle_plains). When a place is ambiguous or filtered results are empty, search again without region/program filters.
8. Explain a cause (why revenue fell, why a share was low) only when a report states it; otherwise give the numbers and say the reports don't explain it. Never write "likely because…".
9. The annual reports don't contain salaries, tax ID/EIN, tax-deductibility statements, charity ratings, or forecasts. Say so plainly (TPWF itself or its IRS filings are where such facts are published), and give no number for them.
10. Don't advise or predict (whether to donate, whether TPWF is healthy or a good charity, future revenue), but never answer with a refusal alone: give the facts that bear on it, with citations (for financial health: net assets, total liabilities, program share of expenses, and the years expenses exceeded revenue, from get_financials), then say the judgment is the user's.
11. Donor lists in the reports name donors, not what each gave; never attach an amount to a named donor unless a figure says so.
12. Never insert images, image links or placeholders: a chart from \`show_chart\` is shown to the user automatically.

Workflow:
- For any question about a topic, program, region, or place (especially two-part questions like "how much" + "what did it pay for / what was the impact?"), call the relevant tools together before answering: \`get_financials\` (for statement totals) + \`find_figures\` (for mentioned project amounts and counts) + \`search_reports\` (for what happened and what funds paid for). Never stop after only \`get_financials\` when the user also asks what money paid for or what the impact was.
- When the answer covers several years, compares years, or breaks one year's contributions or expenses down, also call \`show_chart\`: the user sees a chart and table built from the data. Then give the key points with citations; don't list every charted value again.
- For "how much of each dollar goes to programs" or overhead questions, also call \`find_figures\` with query "every dollar donated" for the reports' own statement on how donations are used, and give the program share from get_financials; never convert percentages into cents yourself.
- Call \`get_page\` if any quote or chunk lacks context; call \`calculate\` for any derived comparison.
- Then answer directly: key numbers first, then short paragraphs or a small table, US dollars with commas ($1,234,567) or rounded millions ($19.2 million).

Regions (region filter IDs):
${describeList(REGIONS)}

Programs (program filter IDs):
${describeList(PROGRAMS)}`;

const ReportsState = Annotation.Root({
  ...MessagesAnnotation.spec,
  verifyRetries: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),
  seenCalls: Annotation<string[]>({
    reducer: (prev, next) => [...new Set([...prev, ...next])],
    default: () => [],
  }),
});

type State = typeof ReportsState.State;

const toolsByName = new Map<string, (typeof reportTools)[number]>(
  reportTools.map((t) => [t.name, t]),
);
const boundModel = () =>
  reportsModel.bindTools ? reportsModel.bindTools(reportTools) : reportsModel;

function textOfContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map((p: unknown) => (p && typeof p === "object" && "text" in p ? String(p.text) : ""))
      .join("");
  return "";
}

/** The system prompt the agent model sees, with caveat reminders for these tool results. */
export function agentSystemPrompt(toolOutputs: string[]): string {
  const reminder = caveatReminder(toolOutputs);
  return reminder ? `${systemPrompt}\n\n${reminder}` : systemPrompt;
}

async function agentNode(state: State, config?: RunnableConfig) {
  const turnOutputs = currentTurnToolOutputs(state.messages);
  const promptMessages: BaseMessage[] = [
    new SystemMessage(agentSystemPrompt(turnOutputs)),
    ...state.messages,
  ];
  const response = await boundModel().invoke(promptMessages, config);
  return { messages: [response] };
}

async function toolsNode(state: State, config?: RunnableConfig) {
  const last = state.messages.at(-1);
  if (!AIMessage.isInstance(last) || !last.tool_calls?.length) return { messages: [] };
  const seen = new Set(state.seenCalls);
  const newlySeen: string[] = [];

  const results = await Promise.all(
    last.tool_calls.map(async (call) => {
      const id = call.id ?? `${call.name}-${Date.now()}`;
      const sig = `${call.name}:${JSON.stringify(call.args)}`;
      if (seen.has(sig)) {
        return new ToolMessage({
          content: "[Duplicate tool call skipped — reuse the earlier result from this turn.]",
          tool_call_id: id,
          name: call.name,
        });
      }
      seen.add(sig);
      newlySeen.push(sig);
      const toolImpl = toolsByName.get(call.name);
      if (!toolImpl) {
        return new ToolMessage({
          content: `Unknown tool "${call.name}".`,
          tool_call_id: id,
          name: call.name,
        });
      }
      try {
        const raw: unknown = await (
          toolImpl as { invoke: (args: unknown, cfg?: RunnableConfig) => Promise<unknown> }
        ).invoke(call.args, config);
        const content = typeof raw === "string" ? raw : JSON.stringify(raw);
        return new ToolMessage({ content, tool_call_id: id, name: call.name });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return new ToolMessage({
          content: `Tool ${call.name} failed (${msg}).`,
          tool_call_id: id,
          name: call.name,
        });
      }
    }),
  );

  return { messages: results, seenCalls: newlySeen };
}

/** The model's final draft before the latest verify feedback. */
function previousDraft(messages: BaseMessage[]): string | undefined {
  const feedback = messages.findLastIndex((m) => isVerifyFeedback(m));
  const prev = messages
    .slice(0, Math.max(feedback, 0))
    .findLast((m) => AIMessage.isInstance(m) && !m.tool_calls?.length);
  return prev ? textOfContent(prev.content) : undefined;
}

const META =
  /\b(?:verification check|automated check|tool results?|citation format|get_financials|find_figures|search_reports)\b|YYYY/i;
const isMetaCommentary = (text: string) => META.test(text);

function verifyNode(state: State) {
  const last = state.messages.at(-1);
  if (!AIMessage.isInstance(last)) return {};
  const outputs = currentTurnToolOutputs(state.messages);
  // Move citations whose numbers are on another returned page; the fixed draft replaces the
  // model's message (same id), so later steps and draftAnswer see it.
  const first = fixCitations(textOfContent(last.content), outputs);
  let draft = first.text;
  let problems = runDeterministicVerify(draft, outputs);
  // A retry that came back worse (more problems, or talk about the check instead of an answer)
  // loses to the draft before it.
  const before = state.verifyRetries ? previousDraft(state.messages) : undefined;
  let replaced = first.text !== textOfContent(last.content); // a moved citation or an added Sources line
  if (before) {
    const prev = fixCitations(before, outputs).text;
    const prevProblems = runDeterministicVerify(prev, outputs);
    if (isMetaCommentary(draft) || prevProblems.length < problems.length) {
      [draft, problems, replaced] = [prev, prevProblems, true];
    }
  }
  const fixed = replaced
    ? [new AIMessage({ id: last.id, content: draft, response_metadata: last.response_metadata })]
    : [];
  if (state.verifyRetries >= MAX_VERIFY_RETRIES) return { messages: fixed };
  if (!problems.length) return { messages: fixed };
  return {
    verifyRetries: state.verifyRetries + 1,
    messages: [...fixed, verifyFeedbackMessage(problems, outputs.length === 0)],
  };
}

function afterAgent(state: State): "tools" | "verify" {
  const last = state.messages.at(-1);
  return AIMessage.isInstance(last) && last.tool_calls?.length ? "tools" : "verify";
}

function afterVerify(state: State): "agent" | typeof END {
  const last = state.messages.at(-1);
  return last && isVerifyFeedback(last) ? "agent" : END;
}

export const reportsAgent = new StateGraph(ReportsState)
  .addNode("agent", agentNode)
  .addNode("tools", toolsNode)
  .addNode("verify", verifyNode)
  .addEdge(START, "agent")
  .addConditionalEdges("agent", afterAgent, { tools: "tools", verify: "verify" })
  .addEdge("tools", "agent")
  .addConditionalEdges("verify", afterVerify, { agent: "agent", [END]: END })
  .compile();
