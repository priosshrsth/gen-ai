import { toBaseMessages, toUIMessageStream } from "@ai-sdk/langchain";
import { validateUIMessages, type UIMessageChunk } from "ai";

import { chatAgent } from "./chat.agent";
import type { ChatContext } from "./chat.context";

// Business logic only — no Elysia imports, so it's testable and reusable outside HTTP.

export type StreamChatInput = {
  messages: unknown[];
  // useChat's chat id; becomes the LangSmith `thread_id` so a conversation's turns group together.
  threadId?: string;
  signal?: AbortSignal;
  context?: ChatContext;
};

// Throws ai's TypeValidationError when `messages` aren't valid UI messages.
export async function streamChat({
  messages,
  threadId,
  context,
  signal,
}: StreamChatInput): Promise<ReadableStream<UIMessageChunk>> {
  const uiMessages = await validateUIMessages({ messages });
  // LangSmith tracing is automatic when LANGSMITH_TRACING=true; config metadata is inherited by
  // child runs, so tools/sub-chains added later carry thread_id too.
  const stream = await chatAgent.stream(
    {
      messages: await toBaseMessages(uiMessages),
    },
    {
      signal,
      // No "tools" mode: with it, @ai-sdk/langchain emits each tool result twice (the second part
      // has no `input`), and the saved history then fails validateUIMessages on the next turn.
      // Tool calls and results still stream via "messages".
      streamMode: ["values", "messages"],
      context,
      configurable: threadId ? { thread_id: threadId } : undefined,
    },
  );
  return toUIMessageStream(stream);
}
