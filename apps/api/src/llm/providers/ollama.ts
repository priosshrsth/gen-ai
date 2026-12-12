import { ChatOllama } from "@langchain/ollama";

import { appConfig } from "#src/config/app.config";
import { appEnv } from "#src/config/app.env";

export type OllamaChatOptions = {
  think?: boolean;
  temperature?: number;
  topP?: number;
  numPredict?: number;
};

// `think`: qwen3.5 reasons before answering. Better answers, but seconds slower per turn.
// `numCtx`: the context window to load the model with. Ollama's default is only 4096 tokens, too
// small for an agent: the system prompt, tool schemas and a few tool results overflow it, and
// Ollama then rejects the request ("the prompt is longer than the context length").
// `temperature`: Ollama defaults to 0.8, which causes factual/RAG agents to embellish details;
// explicit low temperatures keep tool calls and citations grounded.
export const createOllamaChat = (
  model: string,
  { think = true, temperature, topP = 0.9, numPredict }: OllamaChatOptions = {},
) =>
  new ChatOllama({
    baseUrl: appEnv.OLLAMA_BASE_URL,
    model,
    think,
    temperature: temperature ?? (think ? 0.2 : 0),
    topP,
    numPredict: numPredict ?? (think ? 4096 : 2048),
    numCtx: appConfig.llm.localContextTokens,
  });
