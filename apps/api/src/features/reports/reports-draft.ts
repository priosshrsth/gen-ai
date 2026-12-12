import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";

import { RECURSION_LIMIT } from "./reports-chat.service";
import { textOf } from "./reports-chat.repair";
import { reportsAgent } from "./reports.agent";

/** The agent's unchecked draft for one question, with its tool results (for evaluation). */
export async function draftAnswer(
  question: string,
): Promise<{ draft: string; toolOutputs: string[]; toolCalls: string[] }> {
  const result = await reportsAgent.invoke(
    { messages: [new HumanMessage(question)] },
    { recursionLimit: RECURSION_LIMIT },
  );
  const toolOutputs: string[] = [];
  const toolCalls: string[] = [];
  for (const m of result.messages) {
    if (ToolMessage.isInstance(m)) toolOutputs.push(textOf(m.content));
    if (AIMessage.isInstance(m))
      for (const call of m.tool_calls ?? [])
        toolCalls.push(`${call.name} ${JSON.stringify(call.args)}`);
  }
  return { draft: textOf(result.messages.at(-1)?.content ?? ""), toolOutputs, toolCalls };
}
