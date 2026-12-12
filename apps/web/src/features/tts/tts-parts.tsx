"use client";

import { useState } from "react";

// Small pieces shared by the TTS page's forms.

export type OnVoicesChange = (created?: string) => Promise<void>;

export const inputClass =
  "rounded-lg border border-border bg-background px-3 py-1.5 text-sm outline-none focus:border-accent";

/** Runs a save, then refreshes the voice list and selects the new voice. */
export function useSave(onChange: OnVoicesChange) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (name: string, work: () => Promise<void>) => {
    setSaving(true);
    setError(null);
    try {
      await work();
      await onChange(name.trim().toLowerCase());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, save };
}

export function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-2 text-muted ${disabled ? "opacity-40" : ""}`}
    >
      {label}
      <span className="flex items-center gap-2">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-28 accent-(--accent)"
        />
        <span className="w-9 text-right tabular-nums">{value.toFixed(step < 0.1 ? 2 : 1)}</span>
      </span>
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-muted" title={hint}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-(--accent)"
      />
      {label}
    </label>
  );
}
