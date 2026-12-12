import { expect, spyOn, test } from "bun:test";

import { withFakeChatMode, type FakeChatMode } from "#tests/fakes/model";
import { app } from "#src/main";

// The real route → service → agent path. tests/setup.ts swaps Ollama for a scripted model.

const userMessage = { id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] };

const post = (body: unknown) =>
  app.handle(
    new Request("http://localhost/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

const parseSSE = (raw: string) =>
  raw
    .split("\n\n")
    .filter((e) => e.startsWith("data: ") && e !== "data: [DONE]")
    .map((e) => JSON.parse(e.slice(6)) as { type: string; delta?: string; errorText?: string });

async function withMode<T>(mode: FakeChatMode, run: () => Promise<T>) {
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const result = await withFakeChatMode(mode, run);
    return { result, loggedCalls: logged.mock.calls.length };
  } finally {
    logged.mockRestore();
  }
}

test("rejects a body without messages", async () => {
  expect((await post({ id: "c1" })).status).toBe(422);
});

test("rejects an empty messages array", async () => {
  expect((await post({ messages: [] })).status).toBe(422);
});

test("rejects messages that pass the shape check but aren't valid UI messages", async () => {
  // A text part without `text` gets past the loose zod schema; validateUIMessages catches it.
  const res = await post({ messages: [{ id: "m1", role: "user", parts: [{ type: "text" }] }] });
  expect(res.status).toBe(400);
});

test("streams reasoning and text as a UI message stream", async () => {
  const res = await post({ id: "c1", trigger: "submit-message", messages: [userMessage] });

  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  expect(res.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");

  const raw = await res.text();
  expect(raw.trimEnd().endsWith("data: [DONE]")).toBe(true);
  const chunks = parseSSE(raw);
  expect(chunks.map((c) => c.type)).toEqual([
    "start",
    "start-step",
    "reasoning-start",
    "reasoning-delta",
    "reasoning-end",
    "text-start",
    "text-delta",
    "text-delta",
    "text-end",
    "finish-step",
    "finish",
  ]);
  expect(chunks.filter((c) => c.type === "text-delta").map((c) => c.delta)).toEqual([
    "Hello",
    " there",
  ]);
});

// The agent's stream opens before the model runs, so model failures (Ollama down, a crash
// mid-answer) always arrive inside the 200 stream — never as an HTTP 500.
test.each<FakeChatMode>(["fail-before-stream", "fail-mid-stream"])(
  "a model failure (%s) sends a generic error chunk, logged server-side",
  async (mode) => {
    const { result: raw, loggedCalls } = await withMode(mode, async () =>
      (await post({ messages: [userMessage] })).text(),
    );
    expect(parseSSE(raw)).toContainEqual({ type: "error", errorText: "Something went wrong" });
    expect(raw).not.toContain("ECONNREFUSED");
    expect(raw).not.toContain("oom");
    expect(loggedCalls).toBeGreaterThan(0);
  },
);
