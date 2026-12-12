import { Elysia } from "elysia";

import { appConfig } from "#src/config/app.config";
import { appEnv } from "#src/config/app.env";
import { corsPlugin } from "#src/plugins/cors.plugin";
import { errorHandler } from "#src/plugins/error-handler.plugin";
import { ChatRoutes } from "#src/features/chat/chat.routes";
import { QuizRoutes } from "#src/features/quiz/quiz.routes";
import { setupQuizDb } from "#src/features/quiz/quiz.service";
import { ReportsRoutes } from "#src/features/reports/reports.routes";
import { setupReportsDb } from "#src/features/reports/reports.service";
import { TtsRoutes } from "#src/features/tts/tts.routes";

// Feature routes live in src/features/<name>/<name>.routes.ts and are mounted with `.use()`.
export const app = new Elysia()
  .use(corsPlugin)
  .use(errorHandler)
  .use(ChatRoutes)
  .use(QuizRoutes)
  .use(ReportsRoutes)
  .use(TtsRoutes)
  .get("/", () => ({ message: "API is running" }));

// Only bind a port when run directly; importing `app` (tests, src/index.ts) must not listen.
if (import.meta.main) {
  // Quiz tables + questions from code. A DB outage only disables the quiz, not chat.
  await setupQuizDb().catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.warn("Quiz unavailable: database setup failed.", error);
  });
  await setupReportsDb().catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.warn("Report analyst unavailable: database setup failed.", error);
  });
  app.listen({ port: appEnv.PORT, idleTimeout: appConfig.serverIdleTimeoutSeconds });
  // eslint-disable-next-line no-console
  console.info(`API running at ${app.server?.url.href}`);
}
