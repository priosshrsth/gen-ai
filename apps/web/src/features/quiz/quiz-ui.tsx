import type { AnswerInput, Verdict } from "@gen-ai/api/quiz-types";
import type { ReactNode } from "react";

// Small pieces shared by the quiz pages.

export const isAnswered = (a: AnswerInput | null | undefined) =>
  !!a && (a.dontKnow || a.choice !== null || a.body.trim() !== "");

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
] as const;

export function ago(iso: string): string {
  const seconds = (Date.parse(iso) - Date.now()) / 1000;
  for (const [unit, size] of UNITS)
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  return "just now";
}

const TONES = {
  muted: "bg-subtle text-muted",
  accent: "bg-accent/12 text-accent",
  good: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  warn: "bg-amber-500/14 text-amber-700 dark:text-amber-400",
  bad: "bg-red-500/12 text-red-700 dark:text-red-400",
} as const;
export type Tone = keyof typeof TONES;

export const VERDICT: Record<Verdict, { label: string; tone: Tone; border: string }> = {
  solid: { label: "Solid", tone: "good", border: "border-emerald-500" },
  partial: { label: "Partly there", tone: "warn", border: "border-amber-500" },
  gap: { label: "Gap to fill", tone: "bad", border: "border-red-500" },
};

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function Progress({ value, total }: { value: number; total: number }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemax={total}
        aria-label="Answered"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300"
          style={{ width: `${total ? (value / total) * 100 : 0}%` }}
        />
      </div>
      <span className="shrink-0 text-xs text-muted tabular-nums">
        {value} of {total} answered
      </span>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <p className="rounded-xl border border-red-500/30 bg-red-500/8 px-4 py-3 text-sm text-red-700 dark:text-red-400">
      Couldn’t load: {message}. Is the API running and CedarDB up?
    </p>
  );
}
