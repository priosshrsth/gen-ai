import { TypeValidationError } from "ai";
import { Elysia, ElysiaError, status } from "elysia";

import { HttpError } from "#src/lib/http-error";

// One place for error → HTTP mapping, so routes can just throw.
// - Elysia's own client errors (404, 422 validation, 400 parse, …) pass through unchanged.
// - Invalid UI messages (ai's validateUIMessages) → 400 with the reason.
// - HttpError (lib/http-error.ts) → its own status and message.
// - Anything else: log the details server-side, give clients a generic 500.
export const errorHandler = new Elysia({ name: "error-handler" })
  .onError(({ error }) => {
    if (error instanceof ElysiaError && (error.status ?? 500) < 500) return;
    if (TypeValidationError.isInstance(error)) return status(400, error.message);
    if (error instanceof HttpError) return status(error.status, error.message);
    // eslint-disable-next-line no-console
    console.error(error);
    return status(500, "Something went wrong");
  })
  .as("global");
