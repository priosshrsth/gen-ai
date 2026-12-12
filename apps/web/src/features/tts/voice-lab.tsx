"use client";

import type { VoiceList } from "@gen-ai/api/tts-types";
import { Play, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { IconButton } from "src/components/ui/icon-button";

import { CloneForm } from "./clone-form";
import { DescribeForm } from "./describe-form";
import { ttsApi } from "./tts-api";
import type { OnVoicesChange } from "./tts-parts";

// Make your own voices: cloned from a clip (clone-form.tsx) or from a description
// (describe-form.tsx). Both are saved on the TTS server (~/workspace/ai/velvetvoice-api/voices)
// and then work by name, like the built-in ones.

type Props = {
  voices: VoiceList | null;
  onChange: OnVoicesChange;
};

export function VoiceLab({ voices, onChange }: Props) {
  const [tab, setTab] = useState<"clone" | "describe">("clone");
  return (
    <section className="mt-12">
      <h2 className="mb-1 text-lg font-semibold tracking-tight">Your voices</h2>
      <p className="mb-4 text-sm text-muted">Clone one from a short clip, or describe one.</p>

      <CustomVoices voices={voices} onChange={onChange} />

      <div className="rounded-2xl border border-border bg-surface">
        <div className="flex gap-1 border-b border-border p-1 text-sm">
          {(["clone", "describe"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 transition ${
                tab === t ? "bg-subtle text-foreground" : "text-muted hover:text-foreground"
              }`}
            >
              {t === "clone" ? "Clone from audio" : "Describe a voice"}
            </button>
          ))}
        </div>
        <div className="p-4">
          {tab === "clone" ? (
            <CloneForm onChange={onChange} />
          ) : (
            <DescribeForm onChange={onChange} />
          )}
        </div>
      </div>
    </section>
  );
}

function CustomVoices({ voices, onChange }: Props) {
  const audio = useRef<HTMLAudioElement | null>(null);
  if (!voices?.custom.length) return null;
  const play = (name: string) => {
    audio.current?.pause();
    audio.current = new Audio(ttsApi.sampleUrl(name));
    void audio.current.play();
  };
  return (
    <ul className="mb-4 flex flex-wrap gap-2">
      {voices.custom.map((name) => (
        <li
          key={name}
          className="flex items-center gap-1 rounded-xl border border-border bg-surface py-1 pr-1 pl-3 text-sm"
        >
          {name}
          <IconButton label="Play the reference" onClick={() => play(name)}>
            <Play className="size-3.5" />
          </IconButton>
          <IconButton
            label="Delete"
            onClick={() => {
              if (!confirm(`Delete the voice “${name}”?`)) return;
              void ttsApi.remove(name).then(() => onChange());
            }}
          >
            <Trash2 className="size-3.5" />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}
