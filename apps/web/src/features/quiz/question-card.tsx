"use client";

import type { AnswerInput, Confidence, Feedback, QuestionView } from "@gen-ai/api/quiz-types";
import { useEffect, useRef, useState } from "react";

import { Markdown } from "src/components/markdown";

import { ago, Chip, isAnswered, VERDICT } from "./quiz-ui";
import { useAutosave, type SaveState } from "./use-autosave";
import { CheckButton, CheckExtras, LiveCheck } from "./check-panel";
import { useCheck, type CheckState } from "./use-check";

const EMPTY: AnswerInput = { body: "", choice: null, confidence: null, dontKnow: false };
const CONFIDENCE: [Confidence, string][] = [
  [1, "Guess"],
  [2, "Fairly sure"],
  [3, "Sure"],
];

const pill = (on: boolean, shape = "rounded-lg text-sm") =>
  `${shape} border px-3 py-1.5 transition focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none ${
    on
      ? "border-accent bg-accent/10 font-medium text-accent"
      : "border-border bg-surface hover:border-accent/50 hover:bg-subtle"
  }`;

interface QuestionCardProps {
  number: number;
  question: QuestionView;
  onAnswered: (id: string, answered: boolean) => void;
}

export function QuestionCard({ number, question, onAnswered }: QuestionCardProps) {
  const [draft, setDraft] = useState<AnswerInput>(() => {
    const a = question.answer;
    return a
      ? { body: a.body, choice: a.choice, confidence: a.confidence, dontKnow: a.dontKnow }
      : EMPTY;
  });
  const save = useAutosave(question.id);
  const check = useCheck(question.id, save.flush, question.feedback);
  const answered = isAnswered(draft);
  const updatedAt = save.savedAt ?? question.answer?.updatedAt ?? null;

  const update = (patch: Partial<AnswerInput>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onAnswered(question.id, isAnswered(next));
    save.schedule(next);
  };

  return (
    <article
      className={`rounded-2xl border bg-surface p-5 shadow-xs transition-colors ${
        answered ? "border-border border-l-[3px] border-l-accent" : "border-border"
      }`}
    >
      <div className="flex gap-3">
        <span
          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
            answered ? "bg-accent/12 text-accent" : "bg-subtle text-muted"
          }`}
        >
          {number}
        </span>
        <div className="min-w-0 flex-1 font-medium [&_.markdown]:text-[0.9375rem] [&_.markdown]:leading-relaxed">
          <Markdown text={question.prompt} />
        </div>
      </div>

      {question.refs.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5 sm:pl-9">
          {question.refs.map((r) => (
            <code
              key={r}
              className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[0.75rem] break-all text-muted"
            >
              {r}
            </code>
          ))}
        </div>
      )}

      {question.kind === "choice" && question.options && (
        <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Answer">
          {question.options.map((opt) => (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={draft.choice === opt}
              className={pill(draft.choice === opt)}
              onClick={() => update({ choice: draft.choice === opt ? null : opt })}
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      <AutoTextarea
        value={draft.body}
        compact={question.kind === "choice"}
        placeholder={
          question.kind === "choice"
            ? "Optional note: what you’ve used it for, what’s unclear…"
            : draft.dontKnow
              ? "Optional: a half-formed guess helps too…"
              : "Your answer…"
        }
        onChange={(body) => update({ body })}
        onBlur={() => void save.flush()}
      />

      <div className="mt-3 flex min-h-8 flex-wrap items-center gap-2">
        {question.kind === "text" && (
          <>
            <button
              type="button"
              aria-pressed={draft.dontKnow}
              className={pill(draft.dontKnow)}
              onClick={() =>
                update({
                  dontKnow: !draft.dontKnow,
                  confidence: draft.dontKnow ? draft.confidence : null,
                })
              }
            >
              No idea
            </button>
            {!draft.dontKnow && draft.body.trim() && (
              <div className="flex" role="radiogroup" aria-label="Confidence">
                {CONFIDENCE.map(([value, label], i) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={draft.confidence === value}
                    className={pill(
                      draft.confidence === value,
                      `text-xs ${i === 0 ? "rounded-l-lg" : "-ml-px"} ${
                        i === CONFIDENCE.length - 1 ? "rounded-r-lg" : ""
                      }`,
                    )}
                    onClick={() =>
                      update({ confidence: draft.confidence === value ? null : value })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <SaveStatus state={save.state} />
        <CheckButton
          running={check.running}
          disabled={!answered}
          again={check.feedback !== null}
          onStart={() => void check.start()}
          onStop={check.stop}
        />
      </div>

      <Review check={check.state} feedback={check.feedback} updatedAt={updatedAt} />
    </article>
  );
}

interface ReviewProps {
  check: CheckState | null;
  feedback: Feedback | null;
  updatedAt: string | null;
}

/** Saved feedback, or a live check in progress, plus what the local model added. */
function Review({ check, feedback, updatedAt }: ReviewProps) {
  return (
    <>
      {check && !check.feedback && <LiveCheck check={check} />}
      {feedback && <FeedbackView feedback={feedback} updatedAt={updatedAt} />}
      {check && <CheckExtras check={check} />}
    </>
  );
}

const SAVE_TEXT: Record<SaveState, string> = {
  idle: "",
  saving: "Saving…",
  saved: "Saved",
  error: "Not saved, will retry",
};

function SaveStatus({ state }: { state: SaveState }) {
  return (
    <span
      className={`ml-auto text-xs ${state === "error" ? "text-red-600 dark:text-red-400" : "text-muted"}`}
      aria-live="polite"
    >
      {SAVE_TEXT[state]}
    </span>
  );
}

interface AutoTextareaProps {
  value: string;
  placeholder: string;
  compact: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
}

function AutoTextarea({ value, placeholder, compact, onChange, onBlur }: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={compact ? 1 : 3}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      className={`mt-4 block w-full resize-none overflow-hidden rounded-xl border border-border bg-background px-3.5 py-2.5 leading-relaxed transition placeholder:text-muted/80 focus:border-accent focus:ring-2 focus:ring-accent/15 focus:outline-none ${
        compact ? "min-h-11 text-sm" : "min-h-24 text-[0.9375rem]"
      }`}
    />
  );
}

function FeedbackView({ feedback, updatedAt }: { feedback: Feedback; updatedAt: string | null }) {
  const v = VERDICT[feedback.verdict];
  const changed = updatedAt !== null && Date.parse(updatedAt) > Date.parse(feedback.createdAt);
  return (
    <div className={`mt-4 rounded-xl border-l-[3px] bg-subtle/70 px-4 py-3 ${v.border}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Chip tone={v.tone}>{v.label}</Chip>
        <span>Reviewed {ago(feedback.createdAt)}</span>
        {changed && <span>· answer changed since</span>}
      </div>
      <Markdown text={feedback.notes} />
      {feedback.lesson && (
        <p className="mt-2 text-xs text-muted">
          Lesson: <code className="font-mono">{feedback.lesson}</code>
        </p>
      )}
    </div>
  );
}
