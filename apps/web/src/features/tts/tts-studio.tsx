"use client";

import { STREAM_SAMPLE_RATE, type VoiceList } from "@gen-ai/api/tts-types";
import { AudioLines, Download, Square, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { PageHeader, PageShell } from "src/components/page";
import { IconButton } from "src/components/ui/icon-button";

import { StreamPlayer, playStream } from "./audio";
import { ttsApi } from "./tts-api";
import { Toggle } from "./tts-parts";
import { VoiceLab } from "./voice-lab";

// Text → speech with VelvetVoice on the local GPU. "Play while generating" streams raw audio and
// starts speaking after the first ~0.3 s of sound is ready; otherwise the page waits for the
// finished mp3. Every result is kept below as a take you can replay or download.

type Take = {
  id: number;
  text: string;
  spokenAs: string | null; // the normalized text, when it differs
  voice: string;
  url: string; // object URL of the audio
  ext: "mp3" | "wav";
};

const SAMPLE =
  "Hey! This voice runs entirely on your own GPU. On 12/06/2026 it read 3.5 km of text in under 2 s.";

export function TtsStudio() {
  const [voices, setVoices] = useState<VoiceList | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [text, setText] = useState(SAMPLE);
  const [voice, setVoice] = useState("anna");
  const [speed, setSpeed] = useState(1);
  const [live, setLive] = useState(true);
  const [normalize, setNormalize] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // status line while working
  const [error, setError] = useState<string | null>(null);
  const [takes, setTakes] = useState<Take[]>([]);
  const abort = useRef<AbortController | null>(null);
  const player = useRef<StreamPlayer | null>(null);
  const nextId = useRef(1);

  const refreshVoices = useCallback(async () => {
    try {
      setVoices(await ttsApi.voices());
      setOffline(null);
    } catch (e) {
      setOffline(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => void refreshVoices(), [refreshVoices]);

  // Leaving the page stops generation and playback. Object URLs are freed with the page.
  useEffect(
    () => () => {
      abort.current?.abort();
      player.current?.close();
    },
    [],
  );

  const stop = () => {
    abort.current?.abort();
    player.current?.close();
    player.current = null;
    setBusy(null);
  };

  const generate = async () => {
    if (!text.trim() || busy) return;
    stop();
    setError(null);
    const controller = (abort.current = new AbortController());
    const stream = live && speed === 1;
    try {
      let input = text.trim();
      let spokenAs: string | null = null;
      if (normalize) {
        setBusy("Normalizing text…");
        input = await ttsApi.normalize(input);
        if (input !== text.trim()) spokenAs = input;
      }
      setBusy("Starting the voice model…"); // instant when warm, ~3 s after an idle spell
      const res = await ttsApi.speak({ input, voice, stream, speed }, controller.signal);
      if (!res.body) throw new Error("Empty response");

      let blob: Blob;
      if (stream) {
        setBusy("Speaking…");
        const p = (player.current = new StreamPlayer(STREAM_SAMPLE_RATE));
        await playStream(res.body, p);
        blob = p.toWav();
        await p.finished();
      } else {
        setBusy("Generating…");
        blob = await res.blob();
      }
      const take: Take = {
        id: nextId.current++,
        text: text.trim(),
        spokenAs,
        voice,
        url: URL.createObjectURL(blob),
        ext: stream ? "wav" : "mp3",
      };
      setTakes((t) => [take, ...t]);
      if (!stream) void new Audio(take.url).play();
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (abort.current === controller) {
        player.current?.close();
        player.current = null;
        setBusy(null);
      }
    }
  };

  const removeTake = (take: Take) => {
    URL.revokeObjectURL(take.url);
    setTakes((t) => t.filter((x) => x.id !== take.id));
  };

  return (
    <PageShell back={{ href: "/", label: "Back to chat" }}>
      <PageHeader eyebrow="Local model" title="Text → Speech">
        VelvetVoice on your GPU: built-in voices, voices cloned from a short clip, or voices made
        from a description. The model starts on first use and unloads itself when idle.
      </PageHeader>

      {offline && (
        <p className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/8 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          {offline}{" "}
          <button type="button" onClick={() => void refreshVoices()} className="underline">
            Retry
          </button>
        </p>
      )}

      <section className="rounded-2xl border border-border bg-surface p-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void generate();
          }}
          rows={5}
          maxLength={5000}
          placeholder="Type something to say…"
          className="w-full resize-y bg-transparent text-base leading-relaxed outline-none placeholder:text-muted"
        />
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border pt-3 text-sm">
          <label className="flex items-center gap-2 text-muted">
            Voice
            <select
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              className="rounded-lg border border-border bg-background px-2 py-1 text-foreground"
            >
              {voices?.custom.length ? (
                <optgroup label="Your voices">
                  {voices.custom.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="Built-in">
                {(voices?.presets ?? ["anna"]).map((v) => (
                  <option key={v} value={v}>
                    {v.replaceAll("_", " ")}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label className="flex items-center gap-2 text-muted">
            Speed
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-20 accent-(--accent)"
            />
            <span className="w-9 tabular-nums">{speed.toFixed(2)}×</span>
          </label>
          <Toggle
            checked={live}
            onChange={setLive}
            label="Play while generating"
            hint={speed !== 1 ? "Only at 1× speed" : undefined}
          />
          <Toggle
            checked={normalize}
            onChange={setNormalize}
            label="Normalize symbols"
            hint="Reads math, dates and symbols as words"
          />
          <div className="ml-auto">
            {busy ? (
              <button
                type="button"
                onClick={stop}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2 transition hover:bg-subtle"
              >
                <Square className="size-4" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void generate()}
                disabled={!text.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 font-medium text-accent-foreground transition hover:opacity-90 disabled:opacity-40"
              >
                <AudioLines className="size-4" />
                Speak
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="mt-3 min-h-5 text-sm">
        {busy && <p className="animate-pulse text-muted">{busy}</p>}
        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/8 px-4 py-3 text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </div>

      {takes.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-sm font-medium text-muted">Takes</h2>
          <ul className="space-y-3">
            {takes.map((take) => (
              <li
                key={take.id}
                className="animate-fade-in rounded-2xl border border-border bg-surface p-4"
              >
                <div className="mb-2 flex items-start gap-3">
                  <p className="line-clamp-2 flex-1 text-sm">{take.text}</p>
                  <span className="shrink-0 rounded-md bg-subtle px-2 py-0.5 text-xs text-muted">
                    {take.voice}
                  </span>
                </div>
                {take.spokenAs && (
                  <p className="mb-2 text-xs text-muted">Spoken as: {take.spokenAs}</p>
                )}
                <div className="flex items-center gap-2">
                  <audio src={take.url} controls className="h-9 flex-1" />
                  <a
                    href={take.url}
                    download={`${take.voice}-${take.id}.${take.ext}`}
                    aria-label="Download"
                    className="flex size-7 items-center justify-center rounded-lg text-muted transition hover:bg-subtle hover:text-foreground"
                  >
                    <Download className="size-4" />
                  </a>
                  <IconButton label="Remove" onClick={() => removeTake(take)}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <VoiceLab
        voices={voices}
        onChange={async (created) => {
          await refreshVoices();
          if (created) setVoice(created);
        }}
      />
    </PageShell>
  );
}
