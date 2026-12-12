import { appEnv } from "#src/config/app.env";
import { HttpError } from "#src/lib/http-error";

import type { VoiceList } from "./tts.types";

// Talks to the local VelvetVoice server (~/workspace/ai/velvetvoice-api) through llama-swap. The
// first request after an idle spell starts it (~3 s); later ones answer in well under a second.
// Audio is passed through as a stream: the API never buffers whole files.

/** A TTS-server error with the server's own message (FastAPI sends `{"detail": "..."}`). */
export class TtsError extends HttpError {
  override name = "TtsError";
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${appEnv.TTS_BASE_URL}${path}`, init);
  } catch {
    throw new TtsError(
      503,
      "llama-swap isn't running, so the TTS server can't start. Run: systemctl --user start llama-swap",
    );
  }
  if (res.ok) return res;
  const text = await res.text();
  let message = text || `TTS server error ${res.status}`;
  try {
    const detail = (JSON.parse(text) as { detail?: unknown }).detail;
    // Validation errors are a list of {msg}; our own errors are a string.
    if (typeof detail === "string") message = detail;
    else if (Array.isArray(detail))
      message = detail.map((d: { msg?: string }) => d.msg ?? "").join("; ");
  } catch {
    // not JSON: keep the text
  }
  // 5xx from upstream stays a 502 for our clients: the problem is behind us, not in their request.
  throw new TtsError(res.status >= 500 ? 502 : res.status, message);
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function listVoices(): Promise<VoiceList> {
  const { presets, custom } = (await (await call("/v1/voices")).json()) as VoiceList;
  return { presets, custom };
}

/**
 * Speech for `input` as a streaming Response body. With `stream`, raw 16-bit PCM arrives chunk by
 * chunk while the model is still generating, so playback can start almost at once; otherwise
 * it's one finished mp3/wav file. `signal` stops generation when the client leaves.
 */
export async function speak(
  body: {
    input: string;
    voice: string;
    stream: boolean;
    format: "mp3" | "wav";
    speed: number;
    seed: number;
  },
  signal: AbortSignal,
): Promise<Response> {
  const { stream, format, ...rest } = body;
  const res = await call("/v1/audio/speech", {
    ...json({ ...rest, stream, response_format: stream ? "pcm" : format }),
    signal,
  });
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": "no-cache, no-transform", // let chunks through unbuffered
    },
  });
}

/** Rewrites symbols, math, dates etc. as words (`≤` → "less than or equal to"). */
export async function normalize(text: string): Promise<string> {
  return ((await (await call("/v1/normalize", json({ text }))).json()) as { text: string }).text;
}

/** Saves a new custom voice cloned from ≥ 3 s of speech. */
export async function cloneVoice({ name, file }: { name: string; file: File }) {
  const form = new FormData();
  form.set("name", name);
  form.set("file", file, file.name || "reference.wav");
  return (await call("/v1/voices/clone", { method: "POST", body: form })).json() as Promise<{
    name: string;
    seconds: number;
  }>;
}

/** Saves a new custom voice matched to a text description, then tweaked by the controls. */
export async function designVoice(
  body: { name: string; description: string } & Record<string, unknown>,
) {
  return (await call("/v1/voices/design", json(body))).json() as Promise<{
    name: string;
    seconds: number;
  }>;
}

/** The reference audio a custom voice was made from (WAV). */
export async function voiceSample(name: string): Promise<Response> {
  const res = await call(`/v1/voices/${name}/sample`);
  return new Response(res.body, { headers: { "content-type": "audio/wav" } });
}

export async function deleteVoice(name: string): Promise<void> {
  await call(`/v1/voices/${name}`, { method: "DELETE" });
}
