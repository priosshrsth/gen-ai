// Lesson 1 · Solution to 1-tokenizer.ts. Byte-level BPE, the algorithm Qwen, GPT and Llama use.
//
//   bun lessons/01-one-llm-call/solutions/1-tokenizer.ts " Kathmandu" " नमस्ते" " asdfqwer"
/* eslint-disable no-console -- a CLI demo */
/* eslint-disable no-restricted-imports -- solutions import the lesson's helpers from ../ */

import { countTokens } from "../ollama";
import { rank, readable, toChar, vocab } from "../tokenizer-data";

/** Text → token strings. (Real tokenizers first split text into words with a regex; we take one word.) */
export function encode(word: string): string[] {
  // Step 1: start from single bytes. Every possible text is representable, so nothing is "unknown".
  let parts = [...new TextEncoder().encode(word)].map((b) => toChar[b] ?? "");
  // Step 2: repeatedly merge the adjacent pair that training learned earliest.
  for (;;) {
    let best = -1;
    let bestRank = Infinity;
    for (let i = 0; i < parts.length - 1; i++) {
      const r = rank.get(`${parts[i]} ${parts[i + 1]}`);
      if (r !== undefined && r < bestRank) [best, bestRank] = [i, r];
    }
    // Step 3: stop when no adjacent pair is in the merge list.
    if (best < 0) return parts;
    parts = [
      ...parts.slice(0, best),
      parts.slice(best, best + 2).join(""),
      ...parts.slice(best + 2),
    ];
  }
}

// --- Run it: your tokens vs what Ollama counts -------------------------------------------------

const words =
  Bun.argv.length > 2 ? Bun.argv.slice(2) : ["Hi, how are you", " Kathmandu", " नमस्ते", " 🙂"];
for (const word of words) {
  const tokens = encode(word);
  const shown = tokens.map((t) => `${readable(t)}(${vocab[t] ?? "?"})`).join(" ");
  const ollama = await countTokens(word);
  const check = ollama === tokens.length ? "✓ matches Ollama" : `✗ Ollama counts ${ollama}`;
  console.info(`${JSON.stringify(word)} → ${tokens.length} tokens: ${shown}   ${check}`);
}
