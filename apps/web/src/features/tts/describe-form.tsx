"use client";

import { EMOTIONS, type Emotion } from "@gen-ai/api/tts-types";
import { Sparkles } from "lucide-react";
import { useState } from "react";

import { ttsApi } from "./tts-api";
import { Slider, inputClass, useSave, type OnVoicesChange } from "./tts-parts";

// A voice from a description: the server picks the closest of its reference voices for the text,
// then nudges it with the controls (gender, emotion, pitch, speed).

export function DescribeForm({ onChange }: { onChange: OnVoicesChange }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [gender, setGender] = useState<"" | "male" | "female">("");
  const [emotion, setEmotion] = useState<"" | Emotion>("");
  const [emotionStrength, setEmotionStrength] = useState(0.5);
  const [pitch, setPitch] = useState(0);
  const [speed, setSpeed] = useState(1);
  const { saving, error, save } = useSave(onChange);

  const create = () =>
    save(name, async () => {
      await ttsApi.design({
        name,
        description,
        ...(gender && { gender }),
        ...(emotion && { emotion, emotion_strength: emotionStrength }),
        ...(pitch !== 0 && { pitch }),
        ...(speed !== 1 && { speed }),
      });
      void new Audio(ttsApi.sampleUrl(name.trim().toLowerCase())).play(); // hear what you got
    }).then((done) => done && setName(""));

  return (
    <div className="space-y-4 text-sm">
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={2}
        maxLength={500}
        placeholder="Who is speaking? e.g. “A grizzled old sea captain” or “A cheerful kids’ TV host”"
        className={`${inputClass} w-full resize-y`}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-2 text-muted">
          Gender
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value as typeof gender)}
            className={inputClass}
          >
            <option value="">From description</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 text-muted">
          Emotion
          <select
            value={emotion}
            onChange={(e) => setEmotion(e.target.value as typeof emotion)}
            className={inputClass}
          >
            <option value="">From description</option>
            {EMOTIONS.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <Slider
          label="Emotion strength"
          value={emotionStrength}
          onChange={setEmotionStrength}
          min={0}
          max={2}
          step={0.1}
          disabled={!emotion}
        />
        <Slider label="Pitch" value={pitch} onChange={setPitch} min={-5} max={5} step={0.5} />
        <Slider label="Speed" value={speed} onChange={setSpeed} min={0.5} max={1.5} step={0.05} />
      </div>
      <div className="flex items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="name, e.g. captain"
          className={`${inputClass} w-48`}
        />
        <button
          type="button"
          disabled={!description.trim() || !name.trim() || saving}
          onClick={() => void create()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-1.5 font-medium text-accent-foreground transition hover:opacity-90 disabled:opacity-40"
        >
          <Sparkles className="size-4" />
          {saving ? "Creating… (first time ~20 s)" : "Create voice"}
        </button>
      </div>
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}
