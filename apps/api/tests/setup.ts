import { mock } from "bun:test";

import { fakeChatModel } from "#tests/fakes/model";

// Preloaded before every test file (bunfig.toml). Tests never reach Ollama: the scripted model is
// in place before anything imports the agent. Control it with `withFakeChatMode`.
await mock.module("#src/llm/model", () => ({
  chatModel: fakeChatModel,
  reportsModel: fakeChatModel,
  fastModel: fakeChatModel,
  providerTools: [],
}));
