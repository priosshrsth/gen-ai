// Lesson 1 · Exercise 1: a tokenizer from scratch.
//
//   bun lessons/01-one-llm-call/1-tokenizer.ts " Kathmandu" " नमस्ते" " asdfqwer"
//
// Write encode() below. Everything else is done: the vocabulary, the merge ranks and the byte table
// come from tokenizer-data.ts (qwen3.5's real tokenizer). When your encode() is right, every line
// the script prints ends in "✓ matches Ollama". The README explains the algorithm in three steps.
// Stuck? solutions/1-tokenizer.ts.
/* eslint-disable no-console -- a CLI demo */
/* eslint-disable @typescript-eslint/no-unused-vars -- imports your TODOs will use */

import { countTokens } from "./ollama";
import { rank, readable, toChar, vocab } from "./tokenizer-data";

/**
 * Text → token strings, e.g. "Hi, how are you" → ["Hi", ",", "Ġhow", "Ġare", "Ġyou"].
 *
 * You have:
 * - `new TextEncoder().encode(word)`: the UTF-8 bytes of the text (a Uint8Array of 0–255)
 * - `toChar[byte]`: each byte as one printable character (a space, byte 32, is "Ġ")
 * - `rank.get("a b")`: the merge rank of the pair "a" + "b", or undefined if they never merge.
 *   Lower rank = learned earlier in training = merge first.
 */
export function encode(word: string): string[] {
  // TODO step 1: turn `word` into a list of single-byte strings.
  // TODO step 2: find the adjacent pair with the lowest rank, and join it into one string.
  // TODO step 3: repeat step 2 until no adjacent pair has a rank. What's left is the tokens.
  throw new Error(`TODO: write encode() (called with ${JSON.stringify(word)})`);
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
