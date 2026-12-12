import { appConfig } from "#src/config/app.config";
import { appEnv } from "#src/config/app.env";

// Text → vector with Ollama's /api/embed. The model returns unit-length vectors, so cosine
// distance (`<=>` in SQL) ranks by meaning.
//
// qwen3-embedding is trained with an instruction on the query side only: a question gets
// "Instruct: …\nQuery: …", the passages it should match are embedded as they are.

const QUERY_INSTRUCTION =
  "Given a question about a nonprofit's annual reports, retrieve passages that answer it";

export async function embedDocuments(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += appConfig.embeddings.batchSize)
    out.push(...(await embed(texts.slice(i, i + appConfig.embeddings.batchSize), signal)));
  return out;
}

export async function embedQuery(query: string, signal?: AbortSignal): Promise<number[]> {
  const [vector] = await embed([`Instruct: ${QUERY_INSTRUCTION}\nQuery: ${query}`], signal);
  if (!vector) throw new Error("Embedding model returned no vector");
  return vector;
}

async function embed(input: string[], signal?: AbortSignal): Promise<number[][]> {
  const res = await fetch(`${appEnv.OLLAMA_BASE_URL}/api/embed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: appConfig.embeddings.model, input }),
    signal,
  });
  if (!res.ok)
    throw new Error(`Ollama embed failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const { embeddings } = (await res.json()) as { embeddings: number[][] };
  if (embeddings.length !== input.length)
    throw new Error("Ollama returned the wrong number of embeddings");
  return embeddings;
}

/** pgvector text format, which CedarDB's vector type also parses: "[0.1,0.2,…]". */
export const toVectorLiteral = (v: number[]) => `[${v.join(",")}]`;
