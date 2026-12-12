import { Elysia, status } from "elysia";

import { TtsHttpSchema } from "./tts.schema";
import {
  cloneVoice,
  deleteVoice,
  designVoice,
  listVoices,
  normalize,
  speak,
  voiceSample,
} from "./tts.service";

// Text → speech with VelvetVoice. Thin layer over tts.service.ts; the TTS server's own error
// messages (unknown voice, clip too short, ...) reach the page as they are: TtsError is an HttpError.

export const TtsRoutes = new Elysia({ name: "tts.routes", prefix: "/tts" })
  .get("/voices", () => listVoices())
  .post("/speech", TtsHttpSchema.speech, ({ body, request }) => {
    if (body.stream && body.speed !== 1) return status(422, "Streaming needs speed 1");
    return speak(body, request.signal);
  })
  .post("/normalize", TtsHttpSchema.normalize, async ({ body }) => ({
    text: await normalize(body.text),
  }))
  .post("/voices/clone", TtsHttpSchema.clone, ({ body }) => cloneVoice(body))
  .post("/voices/design", TtsHttpSchema.design, ({ body }) => designVoice(body))
  .get("/voices/:name/sample", TtsHttpSchema.voice, ({ params }) => voiceSample(params.name))
  .delete("/voices/:name", TtsHttpSchema.voice, async ({ params }) => {
    await deleteVoice(params.name);
    return { deleted: params.name };
  });
