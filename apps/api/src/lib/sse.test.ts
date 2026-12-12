import { expect, spyOn, test } from "bun:test";

import { sseResponse } from "./sse";

async function* from<T>(items: T[]) {
  await Promise.resolve();
  yield* items;
}

test("frames each event as `event:` + `data:` lines", async () => {
  const res = sseResponse(from([{ type: "notes", delta: "a\nb" }, { type: "done" }]));
  expect(res.headers.get("content-type")).toStartWith("text/event-stream");
  expect(await res.text()).toBe(
    'event: notes\ndata: {"type":"notes","delta":"a\\nb"}\n\n' +
      'event: done\ndata: {"type":"done"}\n\n',
  );
});

test("turns a thrown error into a generic error event", async () => {
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = sseResponse(
      (async function* () {
        await Promise.resolve();
        yield* [];
        throw new Error("secret detail");
      })(),
    );
    const text = await res.text();
    expect(text).toContain('"message":"Something went wrong"');
    expect(text).not.toContain("secret");
    expect(text).toEndWith('event: done\ndata: {"type":"done"}\n\n');
    expect(logged).toHaveBeenCalledTimes(1);
  } finally {
    logged.mockRestore();
  }
});

test("stops the source when the client disconnects", async () => {
  let cleanedUp = false;
  const res = sseResponse(
    (async function* () {
      try {
        for (;;) {
          await Promise.resolve();
          yield { type: "tick" };
        }
      } finally {
        cleanedUp = true;
      }
    })(),
  );
  const reader = res.body?.getReader();
  await reader?.read();
  await reader?.cancel();
  expect(cleanedUp).toBe(true);
});
