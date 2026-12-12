// The tokenizer's data: qwen3.5's real vocabulary and merge list, plus the byte table that turns
// bytes into printable characters. Not an exercise: 1-tokenizer.ts uses these to write encode().
//
// tokenizer.json is downloaded once into lessons/.cache (git ignores it), so splits and IDs match
// what Ollama feeds the model.
/* eslint-disable no-console -- prints a one-time download notice */

const TOKENIZER_URL = "https://huggingface.co/Qwen/Qwen3.5-9B/resolve/main/tokenizer.json";
const CACHE = new URL("../.cache/qwen3.5-tokenizer.json", import.meta.url);

type TokenizerJson = { model: { vocab: Record<string, number>; merges: (string | string[])[] } };

async function loadTokenizer(): Promise<TokenizerJson> {
  const cached = Bun.file(CACHE);
  if (!(await cached.exists())) {
    console.info("Downloading qwen3.5's tokenizer.json (~13 MB) once…");
    const res = await fetch(TOKENIZER_URL);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    await Bun.write(CACHE, res);
  }
  return (await Bun.file(CACHE).json()) as TokenizerJson;
}

// Step 0: bytes as printable characters. GPT-2's trick: map each of the 256 byte values to a
// visible character, so tokens can be stored as plain strings. A space (byte 32) becomes "Ġ".
function byteTable(): { toChar: string[]; toByte: Map<string, number> } {
  const printable: number[] = [];
  for (let b = 33; b <= 126; b++) printable.push(b);
  for (let b = 161; b <= 172; b++) printable.push(b);
  for (let b = 174; b <= 255; b++) printable.push(b);
  const toChar: string[] = [];
  let extra = 0;
  for (let b = 0; b < 256; b++)
    toChar[b] = String.fromCharCode(printable.includes(b) ? b : 256 + extra++);
  return { toChar, toByte: new Map(toChar.map((c, b) => [c, b])) };
}

export const { toChar, toByte } = byteTable();
const tokenizer = await loadTokenizer();
export const vocab = tokenizer.model.vocab;
// Merge rank: training learned these pairs in this order. Lower rank = more frequent = merge first.
export const rank = new Map(
  tokenizer.model.merges.map((m, i) => [Array.isArray(m) ? m.join(" ") : m, i] as const),
);

/** A token string back to readable text, or "<n bytes>" when it's part of a multi-byte character. */
export function readable(token: string): string {
  const bytes = Uint8Array.from([...token], (c) => toByte.get(c) ?? 0);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^ /, "␣");
  } catch {
    return `<${bytes.length} bytes>`;
  }
}
