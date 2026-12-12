"use client";

import type { UIMessage } from "ai";

import { Markdown } from "src/components/markdown";

// The report agent's unchecked draft, streamed live in a `data-draft` part while the server
// checks it (numbers, citations, fact-check). Shown dimmed and labelled; once the checked
// answer arrives the server clears it, so an unchecked draft never stands as the answer.

type Draft = { text: string; state: "writing" | "checking" | "done" };

function draftOf(message: UIMessage): Draft | null {
  let draft: Draft | null = null;
  for (const part of message.parts)
    if (part.type === "data-draft" && part.data && typeof part.data === "object")
      draft = part.data as Draft;
  return draft;
}

export function DraftAnswer({ message, streaming }: { message: UIMessage; streaming: boolean }) {
  const draft = draftOf(message);
  if (!draft?.text.trim() || draft.state === "done" || !streaming) return null;
  return (
    <section aria-label="Draft answer, not checked yet" className="mb-3">
      <p className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted">
        {draft.state === "writing"
          ? "Draft — writing"
          : "Draft — checking every number and citation"}
      </p>
      <div className="opacity-60">
        <Markdown text={draft.text} />
      </div>
    </section>
  );
}
