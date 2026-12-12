import { expect, test } from "bun:test";

import { app } from "#src/main";

// The real app (with tests/setup.ts's fake model): CORS has to hold for streamed and error
// responses too, or the browser reports a CORS failure instead of the actual result.

const allowed = "https://app.gen-ai.localhost"; // CORS_ORIGINS default
const chatRequest = (origin: string, parts: unknown[] = [{ type: "text", text: "hi" }]) =>
  new Request("http://localhost/chat", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ id: "m1", role: "user", parts }] }),
  });

test("answers the preflight for the web app's origin", async () => {
  const res = await app.handle(
    new Request("http://localhost/chat", {
      method: "OPTIONS",
      headers: {
        origin: allowed,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    }),
  );
  expect(res.status).toBeLessThan(300);
  expect(res.headers.get("access-control-allow-origin")).toBe(allowed);
  expect(res.headers.get("access-control-allow-credentials")).not.toBe("true");
});

test("adds CORS headers to the streamed chat response", async () => {
  const res = await app.handle(chatRequest(allowed));
  expect(res.status).toBe(200);
  expect(res.headers.get("access-control-allow-origin")).toBe(allowed);
  await res.text();
});

test("adds CORS headers to error responses", async () => {
  // Invalid UI message → 400 from the error-handler plugin, the same path as a 500.
  const res = await app.handle(chatRequest(allowed, [{ type: "text" }]));
  expect(res.status).toBe(400);
  expect(res.headers.get("access-control-allow-origin")).toBe(allowed);
});

test("does not allow other origins", async () => {
  const res = await app.handle(chatRequest("https://evil.example"));
  expect(res.headers.get("access-control-allow-origin")).toBeNull();
  await res.text();
});
