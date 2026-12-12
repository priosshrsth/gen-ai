import { Elysia, status } from "elysia";

import { sseResponse } from "#src/lib/sse";

import { checkAnswer } from "./quiz-check.service";
import { QuizHttpSchema } from "./quiz.schema";
import {
  dismissRecommendation,
  getCheckTarget,
  getQuiz,
  listQuizzes,
  listRecommendations,
  saveAnswer,
  submitQuiz,
} from "./quiz.service";

// Controller: routing and validation only. DB errors map to a generic 500 in the error-handler plugin.
export const QuizRoutes = new Elysia({ name: "quiz.routes", prefix: "/quiz" })
  .get("/", () => listQuizzes())
  .get("/recommendations", () => listRecommendations())
  .post("/recommendations/:id/dismiss", QuizHttpSchema.dismissRecommendation, async ({ params }) =>
    (await dismissRecommendation(params.id)) ? { ok: true } : status(404, "Not found"),
  )
  .put("/answers/:questionId", QuizHttpSchema.saveAnswer, async ({ params, body }) =>
    (await saveAnswer(params.questionId, body)) ? { ok: true } : status(404, "Not found"),
  )
  // Live check: grades the *saved* answer (the client flushes its autosave first) and streams
  // progress as Server-Sent Events. POST, not GET: it has a cost and saves feedback.
  // request.signal stops Qwen and the claude process when the client disconnects.
  .post("/answers/:questionId/check", QuizHttpSchema.check, async ({ params, request }) => {
    const target = await getCheckTarget(params.questionId);
    if (!target) return status(404, "Not found");
    if (target.answer === null) return status(409, "Answer the question first");
    return sseResponse(checkAnswer({ ...target, answer: target.answer }, request.signal));
  })
  .get("/:id", QuizHttpSchema.get, async ({ params }) => {
    const quiz = await getQuiz(params.id);
    return quiz ?? status(404, "Not found");
  })
  .post("/:id/submit", QuizHttpSchema.submit, async ({ params }) => {
    const submittedAt = await submitQuiz(params.id);
    return submittedAt ? { submittedAt } : status(404, "Not found");
  });
