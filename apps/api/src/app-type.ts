import type { app } from "#src/main";

// Type-only export for a typed client in apps/web (e.g. Eden Treaty). Never import at runtime.
export type App = typeof app;
