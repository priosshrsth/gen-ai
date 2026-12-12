import { mock } from "bun:test";

import { fakeChatModel } from "#tests/fakes/model";

// DATABASE_URL is required and has no default; `bun test` doesn't load .env.local. Tests that
// reach the database mock it, so a placeholder is enough (an explicit value still wins).
process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5433/test";

// Preloaded before every test file (bunfig.toml). Tests never reach Ollama: the scripted model is
// in place before anything imports the agent. Control it with `withFakeChatMode`.
await mock.module("#src/llm/model", () => ({
  chatModel: fakeChatModel,
  reportsModel: fakeChatModel,
  fastModel: fakeChatModel,
  providerTools: [],
}));
