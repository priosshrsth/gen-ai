// Lesson 1 · Exercise 2: one LLM call by hand, no LangChain.
//
//   bun lessons/01-one-llm-call/2-messages.ts
//
// Write chat() and buildHistory(). The four experiments below are done: before running them, write
// down what you expect each to print, then compare. Stuck? solutions/2-messages.ts.
/* eslint-disable no-console -- a CLI demo */
/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/require-await -- stubs for your TODOs */

import { countTokens, MODEL, OLLAMA } from "./ollama";

type Message = { role: "system" | "user" | "assistant" | "tool"; content: string };
type Options = { temperature?: number; num_ctx?: number; num_predict?: number };

/**
 * One call to Ollama's /api/chat. The model sees exactly `messages`, nothing else.
 *
 * POST `${OLLAMA}/api/chat` with JSON `{ model: MODEL, messages, options, stream: false, think: false }`.
 * From the JSON reply, return `message.content` (trimmed) as `reply` and `prompt_eval_count` as
 * `promptTokens`: how many tokens the model read for this call.
 */
async function chat(
  messages: Message[],
  options: Options = {},
): Promise<{ reply: string; promptTokens: number }> {
  // TODO
  throw new Error(`TODO: write chat() (${messages.length} messages, ${JSON.stringify(options)})`);
}

/** A long fake history: `notes` user/assistant pairs, each note ~200 tokens, with a code word. */
function buildHistory(notes: number): Message[] {
  // TODO: for each i below `notes`, two messages:
  //   user:      "Note <i>. The code word for note <i> is <CODE_WORDS[i]>. " + filler
  //   assistant: "Noted."
  // Tip: "apple banana cherry ".repeat(60) is about 180 tokens of filler.
  throw new Error(`TODO: write buildHistory(${notes})`);
}
const CODE_WORDS = ["MANGO", "RIVER", "TIGER", "CLOUD", "STONE", "LOTUS"];

// 1. Memory: the model only knows what's in this call's messages.
const fact: Message = { role: "user", content: "My favourite city is Pokhara. Just say OK." };
const question: Message = { role: "user", content: "What is my favourite city? One word." };
const first = await chat([fact]);
console.info("1. Without history:", (await chat([question])).reply);
console.info(
  "   With history:   ",
  (await chat([fact, { role: "assistant", content: first.reply }, question])).reply,
);

// 2. The chat template: what the model is sent is more than your text.
const hello = "Hi, how are you";
const templated = await chat([{ role: "user", content: hello }], { num_predict: 1 });
console.info(
  `2. "${hello}" is ${await countTokens(hello)} tokens of text, but the call cost ${templated.promptTokens}.`,
);

// 3. The context window: over num_ctx, Ollama drops the oldest messages, silently.
const system: Message = {
  role: "system",
  content: "Always end your reply with the word PINEAPPLE.",
};
const history = buildHistory(6);
const ask: Message = { role: "user", content: "What was the code word for note 0? One word." };
const all = [system, ...history, ask];
const full = await chat(all, { temperature: 0, num_ctx: 8192 });
const cut = await chat(all, { temperature: 0, num_ctx: 512 });
console.info(`3. num_ctx 8192: ${full.promptTokens} tokens → ${full.reply}`);
console.info(`   num_ctx  512: ${cut.promptTokens} tokens → ${cut.reply}`);

// 4. Temperature: same prompt, three runs each.
const story: Message[] = [
  { role: "user", content: "Write one short sentence about a cat. Nothing else." },
];
for (const temperature of [0, 1.5]) {
  const replies = [];
  for (let i = 0; i < 3; i++) replies.push((await chat(story, { temperature })).reply);
  console.info(`4. temperature ${temperature}:\n   ${replies.join("\n   ")}`);
}
