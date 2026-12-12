"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useState } from "react";

export interface StoredChat {
  id: string;
  title: string;
  updatedAt: number;
  messages: UIMessage[];
}

function read(key: string): StoredChat[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as StoredChat[]) : [];
  } catch {
    return [];
  }
}

function write(key: string, chats: StoredChat[]) {
  try {
    localStorage.setItem(key, JSON.stringify(chats));
  } catch {
    // Quota exceeded or storage disabled — history just won't persist.
  }
}

export function titleFor(messages: UIMessage[]): string {
  const first = messages.find((m) => m.role === "user");
  const text = first?.parts.find((p) => p.type === "text")?.text.trim() ?? "";
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 57)}…` : line || "New chat";
}

/** Conversation history persisted in localStorage. `ready` is false until hydrated on the client. */
export function useChatHistory(storageKey: string) {
  const [chats, setChats] = useState<StoredChat[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setChats(read(storageKey));
    setReady(true);
  }, [storageKey]);

  const save = useCallback(
    (id: string, messages: UIMessage[]) => {
      if (messages.length === 0) return;
      setChats((prev) => {
        const existing = prev.find((c) => c.id === id);
        const updated: StoredChat = {
          id,
          messages,
          title:
            existing?.title && existing.title !== "New chat" ? existing.title : titleFor(messages),
          updatedAt: Date.now(),
        };
        const next = [updated, ...prev.filter((c) => c.id !== id)];
        write(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const remove = useCallback(
    (id: string) => {
      setChats((prev) => {
        const next = prev.filter((c) => c.id !== id);
        write(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  return { chats, ready, save, remove };
}

export function groupByDate(chats: StoredChat[]) {
  // Also keeps `new Date()` out of the prerender, where history is always empty.
  if (chats.length === 0) return [];
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const day = 86_400_000;
  const groups: { label: string; chats: StoredChat[] }[] = [
    { label: "Today", chats: [] },
    { label: "Yesterday", chats: [] },
    { label: "Previous 7 days", chats: [] },
    { label: "Previous 30 days", chats: [] },
    { label: "Older", chats: [] },
  ];
  for (const chat of chats) {
    const t = chat.updatedAt;
    const index =
      t >= startOfToday
        ? 0
        : t >= startOfToday - day
          ? 1
          : t >= startOfToday - 7 * day
            ? 2
            : t >= startOfToday - 30 * day
              ? 3
              : 4;
    groups[index]?.chats.push(chat);
  }
  return groups.filter((g) => g.chats.length > 0);
}
