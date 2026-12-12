// What the quiz routes return. Types only, so apps/web can `import type` them
// (via the `@gen-ai/api/quiz-types` export) without pulling server code into the browser.

export type Verdict = "solid" | "partial" | "gap";

export type Confidence = 1 | 2 | 3; // guess, fairly sure, sure

export type QuizSummary = {
  id: string;
  title: string;
  description: string;
  total: number;
  answered: number;
  reviewed: number;
  submittedAt: string | null;
};

export type AnswerInput = {
  body: string;
  choice: string | null;
  confidence: Confidence | null;
  dontKnow: boolean;
};

export type Answer = AnswerInput & { updatedAt: string };

export type Feedback = {
  verdict: Verdict;
  notes: string;
  lesson: string | null;
  answerSnapshot: string;
  createdAt: string;
};

export type QuestionView = {
  id: string;
  section: string;
  kind: "text" | "choice";
  prompt: string;
  options: string[] | null;
  refs: string[];
  answer: Answer | null;
  feedback: Feedback | null;
};

export type QuizDetail = Pick<QuizSummary, "id" | "title" | "description" | "submittedAt"> & {
  questions: QuestionView[];
};

export type Recommendation = { id: number; title: string; body: string; createdAt: string };

/**
 * Server-sent events from POST /quiz/answers/:questionId/check, in roughly this order:
 * status → verdict → notes… → coach… (Claude's follow-up; all streamed)
 * → feedback (saved) → done. `error` can come at any point.
 */
export type CheckEvent =
  | { type: "status"; message: string }
  | { type: "verdict"; verdict: Verdict }
  | { type: "notes"; delta: string }
  | { type: "feedback"; feedback: Feedback }
  | { type: "coach"; delta: string }
  | { type: "error"; message: string }
  | { type: "done" };
