// App-level constants: the same in every environment. Deployment-specific values go in app.env.ts.

export const appConfig = {
  // Max Bun allows (seconds), so long-running LLM streams aren't cut off.
  serverIdleTimeoutSeconds: 255,
  // Model id per provider; DEFAULT_LLM (app.env.ts) picks which one runs.
  llm: {
    // An Ollama tag (`ollama list`). 9b fits on the 10 GB GPU; on the report evaluation it was as
    // accurate as qwen3.5:35b-a3b and twice as fast (data/tpwf/eval/NOTES.md, 2026-12-10).
    local: "qwen3.5:9b",
    // local: "qwen3.5:35b-a3b",
    // Context window for the local model (Ollama's default is 4096). qwen3.5 supports 262k; 32k
    // fits next to the 35b-a3b weights on a 10 GB GPU with the q8_0 KV cache.
    localContextTokens: 32_768,
    google: "gemini-4-hydrogen", // bare Gemini id from ListModels: no "google:" / "models/" prefix
  },
  // Ollama embedding model for report search (1024-dim vectors; reports.sql must match).
  embeddings: {
    model: "qwen3-embedding:0.6b",
    dimensions: 1024,
    batchSize: 32,
  },
  // Claim-by-claim fact-check of every report answer (features/reports/local-check.service.ts).
  reportsFactCheck: {
    // "local": the local model checks claims batched per cited page and repairs or flags issues.
    // "claude": Claude finds and corrects wrong claims (used as reference in `bun run reports:eval`).
    checker: "local" as "claude" | "local",
    localThinking: false as boolean, // fast structured detail-by-detail check (batched; avoids multi-minute thinking overhead)
    model: "sonnet", // a `claude --model` alias
    timeoutMs: 150_000,
  },
  // Live quiz checks: the local agent asks the Claude Code CLI (`claude -p`) to grade each answer.
  quizGrader: {
    model: "sonnet", // a `claude --model` alias
    maxTurns: 8, // room to Read/Grep the files a question refers to before answering
    timeoutMs: 180_000,
  },
  // Text → speech with VelvetVoice (TTS_BASE_URL in app.env.ts).
  tts: {
    maxChars: 5000, // one request; the server splits it into sentences itself
  },
} as const;
