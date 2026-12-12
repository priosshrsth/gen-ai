import z from "zod";

// Per-request data the app knows but the model shouldn't have to guess (passed via
// `agent.invoke(..., { context })`). Kept apart from chat.agent.ts so the chat service can import
// the type without loading the agent. Tools declare the slice they read (see features/weather/weather.tool.ts).
export const chatContextSchema = z.object({
  coordinates: z
    .object({
      lat: z.number(),
      lng: z.number(),
    })
    .nullish(),
  userAddress: z.string().nullish(),
  name: z.string().nullish(),
});

export type ChatContext = z.infer<typeof chatContextSchema>;
