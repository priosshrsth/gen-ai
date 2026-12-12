import z from "zod";

// Shape check at the HTTP boundary; the service runs ai's `validateUIMessages` for the deep check.
// Loose objects: `useChat` sends extra fields (trigger, metadata, …) we don't want stripped.
const uiMessage = z.looseObject({
  id: z.string(),
  role: z.enum(["system", "user", "assistant"]),
  parts: z.array(z.looseObject({ type: z.string() })),
});

export const ChatHttpSchema = {
  stream: {
    // Body sent by `useChat` from @ai-sdk/react (DefaultChatTransport) in apps/web.
    body: z.looseObject({
      id: z.string().optional(),
      messages: z.array(uiMessage).min(1),
    }),
    // 200 is a UI message stream (SSE), not JSON — only error bodies are described here.
    response: {
      400: z.string(),
    },
  },
} as const;
