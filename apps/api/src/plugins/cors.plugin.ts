import { cors } from "@elysia/cors";

import { appEnv } from "#src/config/app.env";

// Only the web app's origin(s) may call the API from a browser.
// No credentials: nothing uses cookies/auth headers yet — enable when auth lands.
export const corsPlugin = cors({ origin: appEnv.CORS_ORIGINS, credentials: false });
