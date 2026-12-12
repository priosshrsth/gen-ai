import { gradeAndSave } from "./quiz-grade.service";
import type { CheckTarget } from "./quiz.service";
import type { CheckEvent } from "./quiz.types";

// Runs one live check and yields events for the browser (sent as SSE by quiz.routes.ts).
// Claude does all of it: verdict, notes and the follow-up, streamed as it writes them.
//
// This used to be a LangChain agent with the local model (Qwen) as orchestrator: Qwen called a
// grade_answer tool (Claude) and then wrote the follow-up itself. Qwen's follow-ups made things
// up (e.g. an "ollama dev tool" that doesn't exist), so the last word now comes from Claude.

type Target = CheckTarget & { answer: string };

export async function* checkAnswer(
  target: Target,
  signal?: AbortSignal,
): AsyncGenerator<CheckEvent> {
  try {
    const feedback = yield* gradeAndSave(target, signal);
    yield { type: "feedback", feedback };
  } catch (error) {
    if (signal?.aborted) return;
    const reason = error instanceof Error ? error.message : String(error);
    yield { type: "error", message: `Grading failed: ${reason}` };
  }
  if (!signal?.aborted) yield { type: "done" };
}
