/**
 * An error whose message is safe to show clients, with the HTTP status to send. The error-handler
 * plugin returns these as they are; any other error becomes a generic 500. Use it when a route's
 * work fails for a reason the user should see (e.g. an upstream model server's own message).
 */
export class HttpError extends Error {
  override name = "HttpError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
