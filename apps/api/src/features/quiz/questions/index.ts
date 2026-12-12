import { baselineQuiz } from "./001-baseline";
import { lesson1Quiz } from "./002-lesson-1";
import { questionId, type Question, type Quiz } from "./define";

// Order here is the order in the app. To add a quiz: create `NNN-<slug>.ts` and append it.
export const quizzes: Quiz[] = [baselineQuiz, lesson1Quiz];

const byId = new Map<string, Question>(
  quizzes.flatMap((quiz) =>
    quiz.sections.flatMap((s) => s.questions.map((q) => [questionId(quiz, q), q] as const)),
  ),
);

/** The question's definition in code (e.g. for its grading rubric, which isn't stored in the DB). */
export function findQuestion(id: string): Question | undefined {
  return byId.get(id);
}
