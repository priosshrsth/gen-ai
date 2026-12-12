import { clientEnv } from "src/config/client.env";

/**
 * Sends a request to the API and reads a Server-Sent Events reply, calling `onEvent` per event.
 * Resolves when the stream ends. Why not the browser's `EventSource`? It can only GET, and it
 * reconnects by itself when the stream closes, which would start the (slow or paid) job again.
 */
export async function readSSE<E>(path: string, init: RequestInit, onEvent: (e: E) => void) {
  const res = await fetch(new URL(path, clientEnv.NEXT_PUBLIC_API_URL), init);
  if (!res.ok || !res.body) throw new Error((await res.text()) || `HTTP ${res.status}`);
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const bytes of res.body) {
    buffer += decoder.decode(bytes, { stream: true });
    const frames = buffer.split("\n\n"); // an event ends with a blank line
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const data = frame
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => line.slice(6))
        .join("\n");
      if (data) onEvent(JSON.parse(data) as E);
    }
  }
}
