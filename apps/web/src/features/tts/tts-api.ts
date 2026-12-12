import type { Emotion, VoiceList } from "@gen-ai/api/tts-types";

import { clientEnv } from "src/config/client.env";

// Thin client for the API's /tts routes (apps/api/src/features/tts/tts.routes.ts).

const url = (path: string) => new URL(path, clientEnv.NEXT_PUBLIC_API_URL);

async function ok(res: Response) {
  if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
  return res;
}

const postJson = (path: string, body: unknown, signal?: AbortSignal) =>
  fetch(url(path), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  }).then(ok);

export type SpeechOptions = {
  input: string;
  voice: string;
  stream: boolean;
  speed: number;
  seed?: number;
};

export type DesignOptions = {
  name: string;
  description: string;
  emotion?: Emotion;
  emotion_strength?: number;
  gender?: "male" | "female";
  gender_strength?: number;
  speed?: number;
  pitch?: number;
};

export const ttsApi = {
  voices: async () => (await (await ok(await fetch(url("/tts/voices")))).json()) as VoiceList,
  /** The raw response: its body is PCM chunks (stream) or one mp3 file. */
  speak: (options: SpeechOptions, signal: AbortSignal) =>
    postJson("/tts/speech", { ...options, format: "mp3" }, signal),
  normalize: async (text: string) =>
    ((await (await postJson("/tts/normalize", { text })).json()) as { text: string }).text,
  clone: async (name: string, wav: Blob) => {
    const form = new FormData();
    form.set("name", name);
    form.set("file", wav, "reference.wav");
    await ok(await fetch(url("/tts/voices/clone"), { method: "POST", body: form }));
  },
  design: async (options: DesignOptions) => {
    await postJson("/tts/voices/design", options);
  },
  sampleUrl: (name: string) => url(`/tts/voices/${name}/sample`).href,
  remove: async (name: string) => {
    await ok(await fetch(url(`/tts/voices/${name}`), { method: "DELETE" }));
  },
};
