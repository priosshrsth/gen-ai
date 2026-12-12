import type { BaseChatModel } from "@langchain/core/language_models/chat_models";

import { appConfig } from "#src/config/app.config";
import { appEnv } from "#src/config/app.env";
import { createOllamaChat } from "./providers/ollama";
import { ChatGoogle } from "@langchain/google";

// The one chat model the app uses, picked by DEFAULT_LLM. Tests replace this module's `chatModel`
// with a scripted fake (tests/setup.ts), so keep the export name.
/** The Ollama model tag: LOCAL_LLM when set, else app.config.ts. */
export const localModelName = appEnv.LOCAL_LLM ?? appConfig.llm.local;

function createChatModel(): BaseChatModel {
  switch (appEnv.DEFAULT_LLM) {
    case "google":
      return new ChatGoogle({ model: appConfig.llm.google, apiKey: appEnv.GOOGLE_API_KEY });
    case "local":
      return createOllamaChat(localModelName, { think: true, temperature: 0.6 });
  }
}

export const chatModel = createChatModel();

// Low-temperature model for strict factual / report QA and claim repair.
// `think: false` keeps multi-step tool calling + local verification fast on a single local GPU.
export const reportsModel: BaseChatModel =
  appEnv.DEFAULT_LLM === "local"
    ? createOllamaChat(localModelName, { think: false, temperature: 0.1, numPredict: 2048 })
    : chatModel;

// The same model without reasoning ("thinking"), for fast deterministic jobs (temperature 0).
export const fastModel: BaseChatModel =
  appEnv.DEFAULT_LLM === "local"
    ? createOllamaChat(localModelName, { think: false, temperature: 0, numPredict: 4096 })
    : chatModel;

// Provider-side tools (run by the model's API, not by us). Pass them to createAgent's `tools`:
// createAgent binds tools itself and throws MultipleToolsBoundError on a pre-bound model.
export const providerTools: Record<string, unknown>[] =
  appEnv.DEFAULT_LLM === "google" ? [{ googleSearch: {} }] : [];

/** "google / gemini-4-hydrogen" — for startup logs. */
export const chatModelLabel = `${appEnv.DEFAULT_LLM} / ${appEnv.DEFAULT_LLM === "local" ? localModelName : appConfig.llm.google}`;
