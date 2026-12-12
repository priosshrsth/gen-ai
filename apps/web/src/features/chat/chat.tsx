"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { AlertCircle, ArrowDown, RotateCcw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { clientEnv } from "src/config/client.env";

import type { ChatMode } from "./chat-modes";
import { Composer } from "./composer";
import { AssistantAvatar, Message, TypingDots } from "./message";

interface ChatProps {
  id: string;
  initialMessages: UIMessage[];
  onPersist: (id: string, messages: UIMessage[]) => void;
  mode: ChatMode;
}

export function Chat({ id, initialMessages, onPersist, mode }: ChatProps) {
  // The API must answer POST mode.api with a UI message stream.
  const transport = useMemo(
    () => new DefaultChatTransport({ api: new URL(mode.api, clientEnv.NEXT_PUBLIC_API_URL).href }),
    [mode.api],
  );
  const { messages, sendMessage, status, stop, error, regenerate, clearError } = useChat({
    id,
    messages: initialMessages,
    transport,
  });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";

  // Persist on every change except token-by-token streaming updates.
  useEffect(() => {
    if (status !== "streaming") onPersist(id, messages);
  }, [id, messages, status, onPersist]);

  // ---- Stick-to-bottom scrolling ------------------------------------------------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    pinned.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
    pinned.current = nearBottom;
    setShowJump(!nearBottom);
  };

  useLayoutEffect(() => {
    if (pinned.current) scrollToBottom();
  }, [messages, status, error, scrollToBottom]);

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    void sendMessage({ text: trimmed });
    setInput("");
    pinned.current = true;
  };

  const last = messages.at(-1);
  const awaitingFirstToken = status === "submitted" && last?.role === "user";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="scrollbar-thin flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <EmptyState mode={mode} onPick={send} />
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-6 pb-10 sm:px-6">
            {messages.map((m, i) => (
              <Message
                key={m.id}
                message={m}
                isLast={i === messages.length - 1}
                busy={busy}
                onRegenerate={() => void regenerate()}
              />
            ))}

            {awaitingFirstToken && (
              <div className="flex animate-fade-in gap-4">
                <AssistantAvatar />
                <TypingDots />
              </div>
            )}

            {error && (
              <div className="flex animate-fade-in items-start gap-3 rounded-xl border border-red-500/25 bg-red-500/8 px-4 py-3 text-sm">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-500" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-red-700 dark:text-red-300">Something went wrong</p>
                  <p className="mt-0.5 break-words text-muted">{error.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearError();
                    void regenerate();
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium transition hover:bg-subtle"
                >
                  <RotateCcw className="size-3.5" />
                  Retry
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="relative bg-gradient-to-t from-background from-70% to-transparent pt-2">
        {showJump && (
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            aria-label="Scroll to bottom"
            className="absolute -top-10 left-1/2 flex size-9 -translate-x-1/2 animate-fade-in items-center justify-center rounded-full border border-border bg-surface text-muted shadow-lg transition hover:text-foreground"
          >
            <ArrowDown className="size-4" />
          </button>
        )}
        <Composer
          value={input}
          onChange={setInput}
          onSubmit={() => send(input)}
          onStop={() => void stop()}
          busy={busy}
          placeholder={mode.placeholder}
        />
      </div>
    </div>
  );
}

function EmptyState({ mode, onPick }: { mode: ChatMode; onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-4 py-12 sm:px-6">
      <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-fuchsia-500 text-white shadow-lg shadow-accent/25">
        <Sparkles className="size-6" />
      </div>
      <h1 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
        {mode.heading}
      </h1>
      <p className="mt-2 max-w-xl text-center text-sm text-muted">{mode.intro}</p>

      <div className="mt-10 grid w-full gap-3 sm:grid-cols-2">
        {mode.suggestions.map(({ icon: Icon, title, prompt }) => (
          <button
            key={title}
            type="button"
            onClick={() => onPick(prompt)}
            className="group flex items-start gap-3 rounded-2xl border border-border bg-surface p-4 text-left transition hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-md"
          >
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-muted transition group-hover:bg-accent/10 group-hover:text-accent">
              <Icon className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium">{title}</p>
              <p className="mt-0.5 line-clamp-2 text-xs text-muted">{prompt}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
