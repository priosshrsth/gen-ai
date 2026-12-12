"use client";

import { LoaderCircle, Sparkles, Square } from "lucide-react";

import { Markdown } from "src/components/markdown";

import { Chip, VERDICT } from "./quiz-ui";
import type { CheckState } from "./use-check";

// The live-check UI under an answer. Data comes from use-check.ts.

const button =
  "inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs transition hover:border-accent/50 hover:bg-subtle focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50";

interface CheckButtonProps {
  running: boolean;
  disabled: boolean;
  again: boolean;
  onStart: () => void;
  onStop: () => void;
}

export function CheckButton({ running, disabled, again, onStart, onStop }: CheckButtonProps) {
  if (running)
    return (
      <button type="button" className={button} onClick={onStop}>
        <Square className="size-3" />
        Stop
      </button>
    );
  return (
    <button
      type="button"
      disabled={disabled}
      title={disabled ? "Answer first" : "Grade this answer now"}
      className={button}
      onClick={onStart}
    >
      <Sparkles className="size-3.5 text-accent" />
      {again ? "Check again" : "Check now"}
    </button>
  );
}

/** While Claude writes: status, verdict as soon as known, notes streaming in. */
export function LiveCheck({ check }: { check: CheckState }) {
  const v = check.verdict ? VERDICT[check.verdict] : null;
  return (
    <div
      className={`mt-4 rounded-xl border-l-[3px] bg-subtle/70 px-4 py-3 ${v?.border ?? "border-accent"}`}
      aria-live="polite"
      aria-busy={check.running}
    >
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
        {v && <Chip tone={v.tone}>{v.label}</Chip>}
        {check.running && <LoaderCircle className="size-3.5 animate-spin" />}
        <span>{check.status}</span>
      </div>
      {check.notes && <Markdown text={check.notes} />}
      {check.error && <p className="text-sm text-red-700 dark:text-red-400">{check.error}</p>}
    </div>
  );
}

/** Claude's follow-up (a next step), plus status and errors once the feedback is saved. */
export function CheckExtras({ check }: { check: CheckState }) {
  const showStatus = check.feedback && check.running;
  if (!check.coach && !showStatus && !(check.feedback && check.error)) return null;
  return (
    <div className="mt-2 space-y-2 px-1 text-sm">
      {check.coach && (
        <div className="rounded-xl border border-accent/30 bg-accent/5 px-4 py-2.5">
          <span className="text-xs font-semibold text-accent">Next</span>
          <Markdown text={check.coach} />
        </div>
      )}
      {showStatus && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <LoaderCircle className="size-3.5 animate-spin" />
          {check.status}
        </p>
      )}
      {check.feedback && check.error && (
        <p className="text-red-700 dark:text-red-400">{check.error}</p>
      )}
    </div>
  );
}
