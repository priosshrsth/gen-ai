import z from "zod";

// Shape checks at the HTTP boundary. Response types come from quiz.types.ts (shared with apps/web).

const quizParams = z.object({ id: z.string().min(1).max(100) });
const questionParams = z.object({ questionId: z.string().min(1).max(200) });

export const QuizHttpSchema = {
  get: { params: quizParams },
  submit: { params: quizParams },
  saveAnswer: {
    params: questionParams,
    body: z.object({
      body: z.string().max(20_000),
      choice: z.string().max(200).nullable(),
      confidence: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
      dontKnow: z.boolean(),
    }),
  },
  check: { params: questionParams },
  dismissRecommendation: {
    params: z.object({ id: z.coerce.number().int().positive() }),
  },
} as const;
