"use client";

import type { UIMessage } from "ai";
import { Brain, Check, ChevronRight, Copy, RotateCcw, Sparkles } from "lucide-react";
import { useState } from "react";

import { IconButton } from "src/components/ui/icon-button";

import { Markdown } from "src/components/markdown";
import { isOpenUIData, OpenUIBlock } from "src/features/chat/openui-block";
import { useCopy } from "src/components/use-copy";
import { clientEnv } from "src/config/client.env";
import { linkCitations } from "src/features/chat/citations";
import { DraftAnswer } from "src/features/chat/draft-answer";
import { ToolSteps, toolSteps } from "src/features/chat/tool-steps";

export function AssistantAvatar() {
  return (
    <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-fuchsia-500 text-white shadow-sm">
      <Sparkles className="size-3.5" />
    </div>
  );
}

export function TypingDots() {
  return (
    <div className="flex h-7 items-center gap-1" aria-label="Assistant is typing">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 animate-dot rounded-full bg-muted"
          style={{ animationDelay: `${i * 0.16}s` }}
        />
      ))}
    </div>
  );
}

function Reasoning({ text, streaming }: { text: string; streaming: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="group flex items-center gap-1.5 text-sm text-muted transition hover:text-foreground"
        aria-expanded={open}
      >
        <Brain className="size-3.5" />
        <span className={streaming ? "text-shimmer" : undefined}>
          {streaming ? "Thinking…" : "Thought process"}
        </span>
        <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="mt-2 animate-fade-in border-l-2 border-border pl-4 text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-muted">
          {text.trim() || "…"}
        </div>
      )}
    </div>
  );
}

const textOf = (message: UIMessage) =>
  message.parts
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("\n\n")
    .trim();

interface MessageProps {
  message: UIMessage;
  isLast: boolean;
  busy: boolean;
  onRegenerate: () => void;
}

type Part = UIMessage["parts"][number];

function Part({ part, streaming }: { part: Part; streaming: boolean }) {
  switch (part.type) {
    case "text":
      return part.text ? (
        <Markdown text={linkCitations(part.text, clientEnv.NEXT_PUBLIC_API_URL)} />
      ) : null;
    case "reasoning":
      return <Reasoning text={part.text} streaming={streaming && part.state === "streaming"} />;
    default:
      return null; // tools are shown as steps; data-openui charts after the text
  }
}

function Actions({
  text,
  isLast,
  onRegenerate,
}: {
  text: string;
  isLast: boolean;
  onRegenerate: () => void;
}) {
  const { copied, copy } = useCopy();
  return (
    <div
      className={`mt-2 -ml-1.5 flex items-center gap-0.5 transition ${
        isLast ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
      }`}
    >
      <IconButton label={copied ? "Copied" : "Copy"} onClick={() => void copy(text)}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </IconButton>
      {isLast && (
        <IconButton label="Regenerate" onClick={onRegenerate}>
          <RotateCcw className="size-3.5" />
        </IconButton>
      )}
    </div>
  );
}

export function Message({ message, isLast, busy, onRegenerate }: MessageProps) {
  const { copied, copy } = useCopy();
  const text = textOf(message);

  if (message.role === "user") {
    return (
      <div className="group flex animate-fade-in flex-col items-end gap-1">
        <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-subtle px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap">
          {text}
        </div>
        <div className="opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
          <IconButton label={copied ? "Copied" : "Copy"} onClick={() => void copy(text)}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </IconButton>
        </div>
      </div>
    );
  }

  const streaming = isLast && busy;
  const hasText = message.parts.some((p) => p.type === "text" && p.text.trim());
  const steps = toolSteps(message);
  const hasContent =
    hasText || steps.length > 0 || message.parts.some((p) => p.type === "reasoning");
  // Tools are done but the answer is still held back for checking (report answers).
  const checking =
    streaming && !hasText && steps.length > 0 && steps.every((s) => s.state !== "running");

  return (
    <div className="group flex animate-fade-in gap-4">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {!hasContent && streaming && <TypingDots />}
        <ToolSteps steps={steps} checking={checking} />
        {!hasText && <DraftAnswer message={message} streaming={streaming} />}
        {message.parts.map((part, i) => (
          <Part key={`${message.id}-${i}`} part={part} streaming={streaming} />
        ))}

        {message.parts.map((part, i) =>
          part.type === "data-openui" && isOpenUIData(part.data) ? (
            <OpenUIBlock key={`${message.id}-ui-${i}`} data={part.data} />
          ) : null,
        )}

        {!streaming && text && <Actions text={text} isLast={isLast} onRegenerate={onRegenerate} />}
      </div>
    </div>
  );
}
