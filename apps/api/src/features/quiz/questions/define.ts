// Quizzes live in code (versioned, easy to extend); the API syncs them into Postgres on start.
// Answers and feedback reference question ids, so never reuse or rename an id: retire it instead
// (delete it from the file; the row is kept with `retired = true` and its answers stay).

type QuestionBase = {
  id: string;
  prompt: string;
  /** Files in the user's projects the question is about, shown under the prompt. */
  refs?: string[];
  /**
   * For the grader only (never shown): the core idea a solid answer must get right, framings that
   * count as correct, and what's merely nice to add. Write one where reasonable people could
   * disagree on what "correct" means, so live checks grade consistently.
   */
  rubric?: string;
};

export type TextQuestion = QuestionBase & { kind: "text" };

export type ChoiceQuestion = QuestionBase & { kind: "choice"; options: readonly string[] };

export type Question = TextQuestion | ChoiceQuestion;

export type Section = { title: string; questions: Question[] };

export type Quiz = {
  /** Lowercase slug; question ids become `${quiz.id}.${question.id}`. */
  id: string;
  title: string;
  description: string;
  sections: Section[];
};

export const FAMILIARITY = ["Yes", "A little", "No"] as const;

export function defineQuiz(quiz: Quiz): Quiz {
  return quiz;
}

export function questionId(quiz: Quiz, question: Question): string {
  return `${quiz.id}.${question.id}`;
}
