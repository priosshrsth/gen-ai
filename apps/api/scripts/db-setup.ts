// Creates the database named in DATABASE_URL if it's missing, then the quiz tables and rows.
//   bun run db:setup
import { SQL } from "bun";

import { appEnv } from "#src/config/app.env";
import { setupQuizDb } from "#src/features/quiz/quiz.service";
import { sql } from "#src/lib/db";

const url = new URL(appEnv.DATABASE_URL);
const dbName = decodeURIComponent(url.pathname.slice(1));
if (!/^[a-z_][a-z0-9_]*$/.test(dbName)) throw new Error(`Unexpected database name: ${dbName}`);

const adminUrl = new URL(appEnv.DATABASE_URL);
adminUrl.pathname = "/postgres";
const admin = new SQL(adminUrl.href);

try {
  const [exists] = await admin<
    { found: number }[]
  >`select 1 as found from pg_database where datname = ${dbName}`;
  if (exists) {
    console.info(`Database ${dbName} already exists on ${url.host}.`);
  } else {
    await admin.unsafe(`create database "${dbName}"`);
    console.info(`Created database ${dbName} on ${url.host}.`);
  }
} finally {
  await admin.close();
}

await setupQuizDb();
console.info("Quiz tables ready and questions synced.");
await sql.close();
