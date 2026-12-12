// Prints quiz answers as markdown, for Claude to review.
//   bun run quiz:report                     every quiz
//   bun run quiz:report baseline            one quiz
//   bun run quiz:report --unreviewed        only answers with no feedback, or edited since
import { parseArgs } from "node:util";

import { quizReport } from "#src/features/quiz/quiz-review.service";
import { sql } from "#src/lib/db";

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: { unreviewed: { type: "boolean", default: false } },
  allowPositionals: true,
});

console.info(await quizReport({ quizId: positionals[0], unreviewedOnly: values.unreviewed }));
await sql.close();
