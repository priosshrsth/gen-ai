import { validateUIMessages } from "ai";
import { expect, spyOn, test } from "bun:test";
import { Elysia } from "elysia";
import z from "zod";

import { errorHandler } from "./error-handler.plugin";

// A feature plugin mounted after the handler, like ChatRoutes in main.ts.
const feature = new Elysia()
  .get("/boom", () => {
    throw new Error("db password is hunter2");
  })
  .post("/echo", { body: z.object({ text: z.string() }) }, ({ body }) => body.text)
  .get("/bad-messages", () => validateUIMessages({ messages: [{ role: "user" }] }));

const app = new Elysia().use(errorHandler).use(feature);

test("unexpected errors return a generic 500 and are logged server-side", async () => {
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await app.handle(new Request("http://localhost/boom"));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Something went wrong");
    expect(logged).toHaveBeenCalledTimes(1);
  } finally {
    logged.mockRestore();
  }
});

test("Elysia's client errors pass through unchanged", async () => {
  const notFound = await app.handle(new Request("http://localhost/nope"));
  expect(notFound.status).toBe(404);

  const invalid = await app.handle(
    new Request("http://localhost/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  );
  expect(invalid.status).toBe(422);
});

test("invalid UI messages return 400 with the reason, without logging", async () => {
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await app.handle(new Request("http://localhost/bad-messages"));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toBe("Something went wrong");
    expect(logged).not.toHaveBeenCalled();
  } finally {
    logged.mockRestore();
  }
});

test("HttpError keeps its status and message", async () => {
  const { HttpError } = await import("#src/lib/http-error");
  const res = await new Elysia()
    .use(errorHandler)
    .use(
      new Elysia().get("/gone", () => {
        throw new HttpError(404, "Unknown voice 'x'");
      }),
    )
    .handle(new Request("http://localhost/gone"));
  expect(res.status).toBe(404);
  expect(await res.text()).toBe("Unknown voice 'x'");
});
