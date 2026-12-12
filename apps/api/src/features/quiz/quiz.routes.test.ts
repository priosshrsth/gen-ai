import { expect, test } from "bun:test";

import { app } from "#src/main";

// Validation runs before the handler, so these never reach the database.

const request = (method: string, path: string, body?: unknown) =>
  app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

test("rejects an answer with the wrong shape", async () => {
  expect((await request("PUT", "/quiz/answers/baseline.temperature", { body: 1 })).status).toBe(
    422,
  );
});

test("rejects an out-of-range confidence", async () => {
  const res = await request("PUT", "/quiz/answers/baseline.temperature", {
    body: "x",
    choice: null,
    confidence: 4,
    dontKnow: false,
  });
  expect(res.status).toBe(422);
});

test("rejects a non-numeric recommendation id", async () => {
  expect((await request("POST", "/quiz/recommendations/abc/dismiss")).status).toBe(422);
});

test("answers the CORS preflight for saving an answer", async () => {
  const origin = "https://app.gen-ai.localhost"; // CORS_ORIGINS default
  const res = await app.handle(
    new Request("http://localhost/quiz/answers/baseline.temperature", {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "PUT",
        "access-control-request-headers": "content-type",
      },
    }),
  );
  expect(res.status).toBeLessThan(300);
  expect(res.headers.get("access-control-allow-origin")).toBe(origin);
  expect(res.headers.get("access-control-allow-methods")).toContain("PUT");
});

test("rejects a check for an over-long question id", async () => {
  expect((await request("POST", `/quiz/answers/${"x".repeat(201)}/check`)).status).toBe(422);
});
