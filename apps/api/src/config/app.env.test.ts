import { expect, test } from "bun:test";

// Each case loads app.env.ts in a fresh `bun` process with an exact env — the same path the app
// takes, with nothing exported just for tests. `--no-env-file` keeps local .env files out of it.
const modulePath = Bun.fileURLToPath(new URL("./app.env.ts", import.meta.url));
const script = `const { appEnv } = await import(${JSON.stringify(modulePath)}); console.log(JSON.stringify(appEnv));`;

// A placeholder: DATABASE_URL is required and has no default.
const TEST_DB = "postgres://user:pass@localhost:5433/test";

async function loadEnv(env: Record<string, string>) {
  const proc = Bun.spawn([process.execPath, "--no-env-file", "-e", script], {
    env: { DATABASE_URL: TEST_DB, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return exitCode === 0
    ? { ok: true as const, env: JSON.parse(stdout) as Record<string, unknown> }
    : { ok: false as const, error: stderr };
}

test("applies defaults, treats blanks as unset, and coerces values", async () => {
  expect(await loadEnv({})).toEqual({
    ok: true,
    env: {
      APP_ENV: "development",
      PORT: 3001,
      DEFAULT_LLM: "local",
      OLLAMA_BASE_URL: "http://localhost:11434",
      TTS_BASE_URL: "http://127.0.0.1:9292/upstream/velvetvoice",
      DATABASE_URL: TEST_DB,
      CLAUDE_BIN: "claude",
      CORS_ORIGINS: ["https://app.gen-ai.localhost"],
    },
  });

  expect(await loadEnv({ PORT: "  ", OLLAMA_BASE_URL: "" })).toMatchObject({
    env: { PORT: 3001, OLLAMA_BASE_URL: "http://localhost:11434" },
  });

  expect(
    await loadEnv({ PORT: "4000", OLLAMA_BASE_URL: "http://ollama:11434/api/" }),
  ).toMatchObject({ env: { PORT: 4000, OLLAMA_BASE_URL: "http://ollama:11434" } });

  // Comma-separated, trimmed, normalised to bare origins (no path / trailing slash).
  expect(
    await loadEnv({ CORS_ORIGINS: "https://app.example.com/, http://localhost:3000/foo" }),
  ).toMatchObject({ env: { CORS_ORIGINS: ["https://app.example.com", "http://localhost:3000"] } });
});

test("falls back APP_ENV → VERCEL_ENV → NODE_ENV", async () => {
  const [explicit, vercel, node] = await Promise.all([
    loadEnv({ APP_ENV: "staging", VERCEL_ENV: "production", NODE_ENV: "test" }),
    loadEnv({ VERCEL_ENV: "production", NODE_ENV: "test" }),
    loadEnv({ NODE_ENV: "test" }),
  ]);
  expect(explicit).toMatchObject({ env: { APP_ENV: "staging" } });
  expect(vercel).toMatchObject({ env: { APP_ENV: "production" } });
  expect(node).toMatchObject({ env: { APP_ENV: "test" } });
});

test("requires GOOGLE_API_KEY only when DEFAULT_LLM=google", async () => {
  const missing = await loadEnv({ DEFAULT_LLM: "google" });
  expect(missing.ok).toBe(false);
  if (!missing.ok) expect(missing.error).toContain("GOOGLE_API_KEY");

  expect(await loadEnv({ DEFAULT_LLM: "google", GOOGLE_API_KEY: "test-key" })).toMatchObject({
    ok: true,
    env: { DEFAULT_LLM: "google", GOOGLE_API_KEY: "test-key" },
  });
});

test("fails with a readable error naming every bad variable", async () => {
  const result = await loadEnv({ PORT: "abc", APP_ENV: "prod" });
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("Invalid environment variables");
  expect(result.error).toContain("PORT");
  expect(result.error).toContain("APP_ENV");
});
