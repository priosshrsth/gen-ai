// Splits report pages into passages for embedding: small enough that one passage is about one
// thing, with overlap so a sentence cut at a boundary still appears whole in one of them.

const CHUNK_CHARS = 1400;
const OVERLAP_CHARS = 200;
const MIN_TAIL_CHARS = 200; // a shorter last piece is appended to the previous passage instead

/** Splits a page into passages of about CHUNK_CHARS, on sentence boundaries, with some overlap. */
export function chunkText(text: string): string[] {
  if (text.length <= CHUNK_CHARS) return [text];
  const sentences = text.match(/[^.!?\n]+(?:[.!?]+["”’)]?|\n|$)/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  let fresh = ""; // text in `current` that no earlier passage has
  for (const s of sentences) {
    if (current.length + s.length > CHUNK_CHARS && fresh.trim()) {
      chunks.push(current.trim());
      current = current.slice(-OVERLAP_CHARS).replace(/^\S*\s/, ""); // start the overlap on a word
      fresh = "";
    }
    current += s;
    fresh += s;
  }
  if (fresh.trim()) {
    const last = chunks.at(-1);
    if (last !== undefined && fresh.trim().length < MIN_TAIL_CHARS)
      chunks[chunks.length - 1] = `${last} ${fresh.trim()}`;
    else chunks.push(current.trim());
  }
  return chunks;
}
