"use client";

import { Mic, Square, Upload } from "lucide-react";
import { useEffect, useState } from "react";

import { toWav } from "./audio";
import { ttsApi } from "./tts-api";
import { inputClass, useSave, type OnVoicesChange } from "./tts-parts";

// Clone a voice from 3–30 s of one person speaking clearly. Uploads and mic recordings are
// converted to WAV in the browser first: mics record webm, which the server's audio reader can't open.

export function CloneForm({ onChange }: { onChange: OnVoicesChange }) {
  const [name, setName] = useState("");
  const [clip, setClip] = useState<{ wav: Blob; seconds: number; url: string } | null>(null);
  const [recording, setRecording] = useState<{ recorder: MediaRecorder; startedAt: number } | null>(
    null,
  );
  // Only read while recording; seeded in record(). Date.now() at render breaks prerendering.
  const [now, setNow] = useState(0);
  const { saving, error, save } = useSave(onChange);
  const [clipError, setClipError] = useState<string | null>(null);

  useEffect(() => {
    if (!clip) return;
    return () => URL.revokeObjectURL(clip.url);
  }, [clip]);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [recording]);

  const useBlob = async (blob: Blob) => {
    setClipError(null);
    try {
      const { wav, seconds } = await toWav(blob);
      setClip({ wav, seconds, url: URL.createObjectURL(wav) });
    } catch {
      setClipError("Couldn't read that audio. Try WAV, MP3, M4A, OGG or FLAC.");
    }
  };

  const record = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = () => {
      for (const track of stream.getTracks()) track.stop();
      void useBlob(new Blob(parts, { type: recorder.mimeType }));
    };
    recorder.start();
    const startedAt = Date.now();
    setNow(startedAt);
    setRecording({ recorder, startedAt });
  };

  const stopRecording = () => {
    recording?.recorder.stop();
    setRecording(null);
  };

  const tooShort = clip !== null && clip.seconds < 3;

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 transition hover:bg-subtle">
          <Upload className="size-4" />
          Upload a clip
          <input
            type="file"
            accept="audio/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void useBlob(file);
            }}
          />
        </label>
        {recording ? (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 px-3 py-1.5 text-red-600 transition hover:bg-red-500/8"
          >
            <Square className="size-4" />
            Stop · {Math.floor((now - recording.startedAt) / 1000)}s
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void record().catch(() => setClipError("Microphone access was denied."))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 transition hover:bg-subtle"
          >
            <Mic className="size-4" />
            Record
          </button>
        )}
        <span className="text-muted">5–15 s of clear speech works best (first 30 s used).</span>
      </div>

      {clip && (
        <div className="flex items-center gap-3">
          <audio src={clip.url} controls className="h-9 flex-1" />
          <span className={`tabular-nums ${tooShort ? "text-red-600" : "text-muted"}`}>
            {clip.seconds.toFixed(1)}s{tooShort && " · need 3 s+"}
          </span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="name, e.g. my-voice"
          className={`${inputClass} w-48`}
        />
        <button
          type="button"
          disabled={!clip || tooShort || !name.trim() || saving}
          onClick={() =>
            void save(name, () => ttsApi.clone(name, clip?.wav ?? new Blob())).then((done) => {
              if (done) {
                setName("");
                setClip(null);
              }
            })
          }
          className="rounded-xl bg-accent px-4 py-1.5 font-medium text-accent-foreground transition hover:opacity-90 disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save voice"}
        </button>
      </div>
      {(error ?? clipError) && <p className="text-red-600">{error ?? clipError}</p>}
    </div>
  );
}
