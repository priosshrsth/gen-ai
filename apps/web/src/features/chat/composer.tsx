"use client";

import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";

import { Tooltip } from "src/components/ui/tooltip";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  onStop: () => void;
  busy: boolean;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  placeholder = "Message the assistant…",
}: ComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    onSubmit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const canSend = value.trim().length > 0;

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-3xl px-4 pb-3 sm:px-6">
      <div
        className="flex cursor-text flex-col rounded-3xl border border-border bg-surface shadow-[0_2px_12px_-4px_rgb(0_0_0/0.08)] transition focus-within:border-accent/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_12%,transparent)] dark:shadow-none"
        onClick={() => ref.current?.focus()}
      >
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          rows={1}
          aria-label="Message"
          className="scrollbar-thin field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent px-5 pt-4 pb-1 text-[0.9375rem] leading-relaxed outline-none placeholder:text-muted"
        />
        <div className="flex items-center justify-between gap-2 px-3 pb-3">
          <span className="hidden pl-2 text-xs text-muted sm:block">
            <kbd className="font-sans font-medium">Enter</kbd> to send ·{" "}
            <kbd className="font-sans font-medium">Shift + Enter</kbd> for a new line
          </span>
          {busy ? (
            <Tooltip content="Stop generating">
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generating"
                className="ml-auto flex size-9 items-center justify-center rounded-full bg-foreground text-background transition hover:opacity-85"
              >
                <Square className="size-3.5 fill-current" />
              </button>
            </Tooltip>
          ) : (
            <Tooltip content="Send message">
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send message"
                className="ml-auto flex size-9 items-center justify-center rounded-full bg-accent text-accent-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted"
              >
                <ArrowUp className="size-4.5" strokeWidth={2.5} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      <p className="mt-2 text-center text-[0.6875rem] text-muted">
        AI responses can be inaccurate. Verify important information.
      </p>
    </form>
  );
}
