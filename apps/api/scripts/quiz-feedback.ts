// Imports a review written as JSON: per-answer feedback and/or recommendations.
//   bun run quiz:feedback path/to/review.json
//
// {
//   "feedback": [
//     { "questionId": "baseline.tokens-context", "verdict": "partial",
//       "notes": "markdown…", "lesson": "lessons/01-models" }
//   ],
//   "recommendations": [{ "title": "Start with lesson 1", "body": "markdown…" }]
// }
import { importReview, QuizReview } from "#src/features/quiz/quiz-review.service";
import { sql } from "#src/lib/db";

const path = Bun.argv[2];
if (!path) throw new Error("Usage: bun run quiz:feedback <review.json>");

const review = QuizReview.parse(await Bun.file(path).json());
await importReview(review);
console.info(
  `Saved ${review.feedback.length} feedback and ${review.recommendations.length} recommendation(s).`,
);
await sql.close();
