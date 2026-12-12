import { SQL } from "bun";

import { appEnv } from "#src/config/app.env";

// One shared Postgres pool (Bun.sql). It connects lazily on the first query, so importing this
// (e.g. in tests that never touch the DB) opens no connection.
export const sql = new SQL(appEnv.DATABASE_URL);
