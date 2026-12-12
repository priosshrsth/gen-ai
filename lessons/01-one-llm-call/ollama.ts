// Small helpers shared by the lesson scripts. Not an exercise: read it, but the point of the lesson
// is the files that import it.

export const OLLAMA = "http://localhost:11434";
export const MODEL = "qwen3.5:9b";

/**
 * How many tokens `text` is for the model, as Ollama counts it. `raw: true` skips the chat template,
 * so this is the text alone. `num_predict: 1` makes the model stop after one token: we only want
 * `prompt_eval_count`, not an answer.
 */
export async function countTokens(text: string): Promise<number> {
  const res = await fetch(`${OLLAMA}/api/generate`, {
    method: "POST",
    body: JSON.stringify({
      model: MODEL,
      prompt: text,
      raw: true,
      stream: false,
      options: { num_predict: 1 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { prompt_eval_count: number };
  return data.prompt_eval_count;
}
