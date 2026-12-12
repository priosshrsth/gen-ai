import { createUIMessageStreamResponse, type UIMessageChunk } from "ai";

// Streams UI message chunks to `useChat` without leaking error details. Once streaming has started
// (200 sent) the error-handler plugin can't step in, and LangChain's adapter puts the raw error
// message in the stream — so log it here and send the client a generic message.
export function uiMessageStreamResponse(stream: ReadableStream<UIMessageChunk>): Response {
  return createUIMessageStreamResponse({ stream: stream.pipeThrough(hideErrorDetails()) });
}

function hideErrorDetails() {
  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      if (chunk.type !== "error") return controller.enqueue(chunk);
      // eslint-disable-next-line no-console
      console.error("UI message stream failed:", chunk.errorText);
      controller.enqueue({ type: "error", errorText: "Something went wrong" });
    },
  });
}
