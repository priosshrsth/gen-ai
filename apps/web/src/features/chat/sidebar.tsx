"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import {
  AudioLines,
  GraduationCap,
  MessageSquare,
  PanelLeftClose,
  Sparkles,
  SquarePen,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { IconButton } from "src/components/ui/icon-button";

import { groupByDate, type StoredChat } from "./chat-history";

interface SidebarProps {
  chats: StoredChat[];
  ready: boolean;
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  links: { href: string; label: string }[];
}

export function Sidebar({
  chats,
  ready,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onClose,
  links,
}: SidebarProps) {
  const [pendingDelete, setPendingDelete] = useState<StoredChat | null>(null);
  const groups = groupByDate(chats);

  return (
    <aside className="flex h-full w-72 flex-col border-r border-border bg-sidebar">
      <div className="flex h-14 items-center justify-between px-3">
        <div className="flex items-center gap-2 pl-1">
          <div className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-fuchsia-500 text-white">
            <Sparkles className="size-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight">Gen AI</span>
        </div>
        <IconButton label="Close sidebar" side="bottom" size="md" onClick={onClose}>
          <PanelLeftClose className="size-4.5" />
        </IconButton>
      </div>

      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={onNew}
          className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium shadow-xs transition hover:bg-subtle"
        >
          <SquarePen className="size-4" />
          New chat
          <kbd className="ml-auto rounded border border-border px-1.5 font-sans text-[0.625rem] text-muted">
            Ctrl ⇧ O
          </kbd>
        </button>
      </div>

      <nav className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-4" aria-label="Chat history">
        {!ready ? (
          <div className="mt-4 space-y-2 px-1">
            {[70, 55, 80, 45].map((w) => (
              <div
                key={w}
                className="h-4 animate-pulse rounded bg-subtle"
                style={{ width: `${w}%` }}
              />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="mt-10 flex flex-col items-center gap-2 px-4 text-center text-xs text-muted">
            <MessageSquare className="size-5 opacity-60" />
            Your conversations will appear here.
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.label} className="mt-4">
              <h2 className="px-2 pb-1 text-[0.6875rem] font-medium tracking-wide text-muted uppercase">
                {group.label}
              </h2>
              <ul>
                {group.chats.map((chat) => {
                  const active = chat.id === activeId;
                  return (
                    <li key={chat.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => onSelect(chat.id)}
                        aria-current={active ? "page" : undefined}
                        className={`w-full truncate rounded-lg py-1.5 pr-9 pl-2 text-left text-sm transition ${
                          active
                            ? "bg-subtle font-medium text-foreground"
                            : "text-foreground/80 hover:bg-subtle/70"
                        }`}
                      >
                        {chat.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(chat)}
                        aria-label={`Delete “${chat.title}”`}
                        className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted opacity-0 transition group-hover:opacity-100 hover:bg-background hover:text-red-500 focus-visible:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </nav>

      <div className="border-t border-border p-3">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-foreground/80 transition hover:bg-subtle hover:text-foreground"
          >
            <MessageSquare className="size-4" />
            {link.label}
          </Link>
        ))}
        <Link
          href="/quiz"
          className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-foreground/80 transition hover:bg-subtle hover:text-foreground"
        >
          <GraduationCap className="size-4" />
          Learning check-ins
        </Link>
        <Link
          href="/tts"
          className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-foreground/80 transition hover:bg-subtle hover:text-foreground"
        >
          <AudioLines className="size-4" />
          Text → Speech
        </Link>
      </div>

      <AlertDialog.Root
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-surface p-6 shadow-2xl transition-[opacity,scale] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <AlertDialog.Title className="text-base font-semibold">Delete chat?</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted">
              “{pendingDelete?.title}” will be permanently removed. This can’t be undone.
            </AlertDialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <AlertDialog.Close className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium transition hover:bg-subtle">
                Cancel
              </AlertDialog.Close>
              <button
                type="button"
                onClick={() => {
                  if (pendingDelete) onDelete(pendingDelete.id);
                  setPendingDelete(null);
                }}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </aside>
  );
}
