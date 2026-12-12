import z from "zod";

import { appConfig } from "#src/config/app.config";

import { EMOTIONS } from "./tts.types";

// Same rule as the TTS server: lowercase letters, digits, - and _, so a name is also a safe filename.
const voiceName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, "1–48 characters: a–z, 0–9, - or _");

export const TtsHttpSchema = {
  speech: {
    body: z.object({
      input: z.string().trim().min(1).max(appConfig.tts.maxChars),
      voice: z.string().min(1),
      // stream: raw PCM chunks while generating (speed must stay 1); otherwise one finished file.
      stream: z.boolean().default(false),
      format: z.enum(["mp3", "wav"]).default("mp3"),
      speed: z.number().min(0.5).max(2).default(1),
      seed: z.number().int().default(101),
    }),
  },
  normalize: {
    body: z.object({ text: z.string().trim().min(1).max(appConfig.tts.maxChars) }),
  },
  // Multipart form fields arrive as strings. The web page converts uploads and recordings to WAV.
  clone: {
    body: z.object({
      name: voiceName,
      file: z
        .file()
        .mime(["audio/wav", "audio/x-wav", "audio/wave", "audio/flac", "audio/mpeg", "audio/ogg"])
        .max(20 * 1024 * 1024),
    }),
  },
  design: {
    body: z.object({
      name: voiceName,
      description: z.string().trim().min(1).max(500),
      emotion: z.enum(EMOTIONS).optional(),
      emotion_strength: z.number().min(0).max(2).optional(),
      gender: z.enum(["male", "female"]).optional(),
      gender_strength: z.number().min(0).max(1).optional(),
      speed: z.number().min(0.5).max(1.5).optional(),
      pitch: z.number().min(-5).max(5).optional(),
    }),
  },
  voice: { params: z.object({ name: voiceName }) },
} as const;
