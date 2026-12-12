import { z } from "zod";

const envSchema = z
  .object({
    APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
    // Injected by portless in dev.
    PORT: z.coerce.number().int().positive().default(3001),
    // Which chat model runs: "local" (Ollama) or "google" (Gemini). Model ids are in app.config.ts.
    DEFAULT_LLM: z.enum(["google", "local"]).default("local"),
    // Overrides the local (Ollama) model tag from app.config.ts, e.g. LOCAL_LLM=qwen3.5:9b, to
    // compare models with `bun run reports:eval` without editing code.
    LOCAL_LLM: z.string().optional(),
    // Google AI Studio key. Required when DEFAULT_LLM=google (checked below).
    GOOGLE_API_KEY: z.string().optional(),
    // Bare Ollama host. A trailing `/api` (the AI SDK provider's format) is accepted and stripped.
    OLLAMA_BASE_URL: z
      .url()
      .default("http://localhost:11434")
      .transform((url) => url.replace(/\/+$/, "").replace(/\/api$/, "")),
    // Local model servers sit behind llama-swap (~/workspace/linux-config/llama-swap/config.yaml),
    // which starts each one on its first request and stops it when idle.
    // Base URL of the VelvetVoice TTS server (~/workspace/ai/velvetvoice-api). llama-swap's
    // /upstream/<model> passes every path through, including the non-OpenAI voice routes.
    TTS_BASE_URL: z
      .url()
      .default("http://127.0.0.1:9292/upstream/velvetvoice")
      .transform((url) => url.replace(/\/+$/, "")),
    // CedarDB (Postgres-compatible) from ~/workspace/docker-dev. Required, with no default: the
    // credentials belong in apps/api/.env.local, never in the code (`@` in a password is `%40`).
    DATABASE_URL: z.url(),
    // The Claude Code CLI used to grade quiz answers live. Uses your normal `claude` login.
    CLAUDE_BIN: z.string().default("claude"),
    // Comma-separated browser origins allowed to call the API (the web app). Dev default: portless.
    CORS_ORIGINS: z
      .string()
      .default("https://app.gen-ai.localhost")
      .transform((list) => list.split(",").map((origin) => origin.trim()))
      .pipe(z.array(z.url().transform((url) => new URL(url).origin)).min(1)),
  })
  .refine((env) => env.DEFAULT_LLM !== "google" || env.GOOGLE_API_KEY, {
    path: ["GOOGLE_API_KEY"],
    message: "Required when DEFAULT_LLM=google",
  });

class InvalidEnvError extends Error {
  override name = "InvalidEnvError";
  constructor(error: z.ZodError) {
    super(`Invalid environment variables:\n${z.prettifyError(error)}`);
  }
}

/* eslint-disable n/no-process-env -- single source of truth for env access */
// `FOO=` in a .env arrives as "" — treat blanks as unset so defaults apply.
const raw = Object.fromEntries(
  Object.entries(process.env).map(([key, value]) => [key, value?.trim() ? value : undefined]),
);
/* eslint-enable n/no-process-env */

const result = envSchema.safeParse({
  ...raw,
  APP_ENV: raw.APP_ENV ?? raw.VERCEL_ENV ?? raw.NODE_ENV,
});
if (!result.success) throw new InvalidEnvError(result.error);

export const appEnv = result.data;
