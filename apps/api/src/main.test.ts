import { expect, test } from "bun:test";

import { app } from "#src/main";

test("health check responds", async () => {
  const res = await app.handle(new Request("http://localhost/"));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ message: "API is running" });
});
