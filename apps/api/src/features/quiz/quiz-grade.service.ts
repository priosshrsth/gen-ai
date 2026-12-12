import { gradeWithClaude } from "./claude-grader.service";
import { saveFeedback } from "./quiz-review.service";
import type { CheckTarget } from "./quiz.service";
import type { CheckEvent, Feedback } from "./quiz.types";

/**
 * Grades a saved answer with Claude and stores the result as feedback. Yields progress for the
 * UI as it goes. Used by quiz-check.service for live checks.
 */
export async function* gradeAndSave(
  target: CheckTarget & { answer: string },
  signal?: AbortSignal,
): AsyncGenerator<CheckEvent, Feedback> {
  yield { type: "status", message: "Asking Claude…" };
  const grade = yield* gradeWithClaude(
    {
      prompt: target.prompt,
      refs: target.refs,
      rubric: target.rubric,
      answer: target.answer,
      confidence: target.confidence,
    },
    signal,
  );
  // The follow-up is streamed to the page only; the saved feedback is the verdict and notes.
  return saveFeedback({
    questionId: target.questionId,
    verdict: grade.verdict,
    notes: grade.notes,
  });
}
