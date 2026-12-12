import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessageChunk, type BaseMessage } from "@langchain/core/messages";
import { ChatGenerationChunk, type ChatResult } from "@langchain/core/outputs";

// Test fake: a scripted chat model, so the real agent graph runs without Ollama. tests/setup.ts
// installs it for every test file (bun module mocks are process-wide, so there is one instance).

export type FakeChatMode = "ok" | "fail-before-stream" | "fail-mid-stream";

// Shaped like @langchain/ollama's chunks (reasoning in additional_kwargs, provider in
// response_metadata) so the UI stream adapter's reasoning path is exercised.
const ollamaChunk = (content: string, additional_kwargs: Record<string, unknown> = {}) =>
  new ChatGenerationChunk({
    text: content,
    message: new AIMessageChunk({
      content,
      additional_kwargs,
      response_metadata: { model_provider: "ollama" },
    }),
  });

class FakeChatModel extends BaseChatModel {
  mode: FakeChatMode = "ok";

  _llmType() {
    return "fake";
  }

  // The agent binds its tools; this model never calls any, so binding is a no-op.
  override bindTools() {
    return this;
  }

  override async *_streamResponseChunks(
    _messages: BaseMessage[],
    _options: this["ParsedCallOptions"],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    await Promise.resolve();
    if (this.mode === "fail-before-stream") throw new Error("connect ECONNREFUSED 10.0.0.5:11434");
    const script = [
      ollamaChunk("", { reasoning_content: "hmm" }),
      ollamaChunk("Hello"),
      ollamaChunk(" there"),
    ];
    for (const [i, chunk] of script.entries()) {
      if (i === 1 && this.mode === "fail-mid-stream") {
        throw new Error("ollama: model runner crashed (oom)");
      }
      yield chunk;
      await runManager?.handleLLMNewToken(chunk.text, undefined, undefined, undefined, undefined, {
        chunk,
      });
    }
  }

  async _generate(
    messages: BaseMessage[],
    options: this["ParsedCallOptions"],
    runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    let final: ChatGenerationChunk | undefined;
    for await (const chunk of this._streamResponseChunks(messages, options, runManager)) {
      final = final ? final.concat(chunk) : chunk;
    }
    return { generations: final ? [final] : [] };
  }
}

export const fakeChatModel = new FakeChatModel({});

/** Runs `fn` with the fake in `mode`, then resets it. */
export async function withFakeChatMode<T>(mode: FakeChatMode, fn: () => Promise<T>): Promise<T> {
  fakeChatModel.mode = mode;
  try {
    return await fn();
  } finally {
    fakeChatModel.mode = "ok";
  }
}
