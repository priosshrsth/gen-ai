import { Elysia } from "elysia";

import { uiMessageStreamResponse } from "#src/lib/ui-message-stream-response";
import { streamChat } from "./chat.service";
import { ChatHttpSchema } from "./chat.schema";

// Controller: routing and validation only. Errors map to HTTP in the error-handler plugin.
export const ChatRoutes = new Elysia({ name: "chat.routes", prefix: "/chat" }).post(
  "/",
  ChatHttpSchema.stream,
  // request.signal aborts generation when the client disconnects (or hits Stop).
  async ({ body, request }) =>
    uiMessageStreamResponse(
      await streamChat({ messages: body.messages, threadId: body.id, signal: request.signal }),
    ),
  /*
      TODO:- Next we need to create agent and route the request to proper agent.
      Add tools for weather as well
    */
);
