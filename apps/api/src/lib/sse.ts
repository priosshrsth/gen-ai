// Server-Sent Events: a long-lived HTTP response with `content-type: text/event-stream`, where each
// event is a few text lines ending in a blank line:
//
//   event: notes
//   data: {"type":"notes","delta":"Correct but"}
//
// One-way (server → browser) over plain HTTP, which is all a progress stream needs.
// WebSockets would add a second protocol for no gain here.

const encoder = new TextEncoder();

type SseEvent = { type: string };

const frame = (event: SseEvent & Record<string, unknown>) =>
  encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

/**
 * Streams events as SSE. Pulls from `events` only as fast as the client reads, and stops it
 * (`return()`, which runs its `finally` blocks) when the client disconnects.
 * An unexpected error is logged and sent as a generic `error` event (status 200 is already sent).
 */
export function sseResponse<E extends SseEvent>(events: AsyncIterable<E>): Response {
  const iterator = events[Symbol.asyncIterator]();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next: IteratorResult<E> = await iterator.next();
        if (next.done) return controller.close();
        controller.enqueue(frame({ ...next.value }));
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error("SSE stream failed:", error);
        controller.enqueue(frame({ type: "error", message: "Something went wrong" }));
        controller.enqueue(frame({ type: "done" }));
        controller.close();
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform", // no proxy buffering or compression
      "x-accel-buffering": "no",
    },
  });
}
