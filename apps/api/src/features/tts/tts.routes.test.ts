import { expect, test } from "bun:test";

import { app } from "#src/main";

// Validation runs before the handler, so these never reach the TTS server.

const postJson = (path: string, body: unknown) =>
  app.handle(
    new Request(`http://localhost/tts${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

test("rejects empty text", async () => {
  expect((await postJson("/speech", { input: "  ", voice: "anna" })).status).toBe(422);
});

test("rejects text over the length limit", async () => {
  expect((await postJson("/speech", { input: "a".repeat(5001), voice: "anna" })).status).toBe(422);
});

test("rejects streaming at a speed other than 1", async () => {
  const res = await postJson("/speech", { input: "hi", voice: "anna", stream: true, speed: 1.5 });
  expect(res.status).toBe(422);
});

test("rejects a voice name that isn't a safe filename", async () => {
  const res = await postJson("/voices/design", { name: "../etc", description: "a pirate" });
  expect(res.status).toBe(422);
});

test("rejects an unknown emotion", async () => {
  const res = await postJson("/voices/design", {
    name: "pirate",
    description: "a pirate",
    emotion: "bored",
  });
  expect(res.status).toBe(422);
});

test("rejects a clone upload that isn't audio", async () => {
  const form = new FormData();
  form.set("name", "me");
  form.set("file", new File(["hi"], "a.txt", { type: "text/plain" }));
  const res = await app.handle(
    new Request("http://localhost/tts/voices/clone", { method: "POST", body: form }),
  );
  expect(res.status).toBe(422);
});
