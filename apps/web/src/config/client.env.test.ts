import { expect, test } from "bun:test";

// Each case loads client.env.ts in a fresh `bun` process with an exact env, so nothing is
// exported just for tests. `--no-env-file` keeps local .env files out of it.
const modulePath = Bun.fileURLToPath(new URL("./client.env.ts", import.meta.url));
const script = `const { clientEnv } = await import(${JSON.stringify(modulePath)}); console.log(JSON.stringify(clientEnv));`;

async function loadEnv(env: Record<string, string>) {
  const proc = Bun.spawn([process.execPath, "--no-env-file", "-e", script], {
    env,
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

test("parses a valid env", async () => {
  expect(
    await loadEnv({
      NEXT_PUBLIC_API_URL: "https://api.gen-ai.localhost",
      NEXT_PUBLIC_APP_ENV: "development",
    }),
  ).toEqual({
    ok: true,
    env: {
      NEXT_PUBLIC_API_URL: "https://api.gen-ai.localhost",
      NEXT_PUBLIC_APP_ENV: "development",
    },
  });
});

test("fails with a readable error naming every missing or bad variable", async () => {
  const result = await loadEnv({ NEXT_PUBLIC_API_URL: "  ", NEXT_PUBLIC_APP_ENV: "prod" });
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("Invalid environment variables");
  expect(result.error).toContain("NEXT_PUBLIC_API_URL");
  expect(result.error).toContain("NEXT_PUBLIC_APP_ENV");
});
