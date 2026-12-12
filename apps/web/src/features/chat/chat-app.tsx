"use client";

import { generateId } from "ai";
import { PanelLeftOpen, SquarePen } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { IconButton } from "src/components/ui/icon-button";
import { TooltipProvider } from "src/components/ui/tooltip";

import { Chat } from "./chat";
import { CHAT_MODES, type ChatModeId } from "./chat-modes";
import { useChatHistory } from "./chat-history";
import { Sidebar } from "./sidebar";

export function ChatApp({ modeId = "chat" }: { modeId?: ChatModeId }) {
  const mode = CHAT_MODES[modeId];
  const { chats, ready, save, remove } = useChatHistory(mode.storageKey);
  // Created on the client: random ids can't run during prerender (Cache Components).
  const [activeId, setActiveId] = useState("");
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const active = chats.find((c) => c.id === activeId);

  const newChat = useCallback(() => {
    setActiveId(generateId());
    setMobileOpen(false);
  }, []);

  const selectChat = (id: string) => {
    setActiveId(id);
    setMobileOpen(false);
  };

  const deleteChat = (id: string) => {
    remove(id);
    if (id === activeId) newChat();
  };

  useEffect(() => {
    setActiveId(generateId());
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat]);

  const sidebar = (onClose: () => void) => (
    <Sidebar
      chats={chats}
      ready={ready}
      activeId={activeId}
      onSelect={selectChat}
      onNew={newChat}
      onDelete={deleteChat}
      onClose={onClose}
      links={mode.links}
    />
  );

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-dvh w-full overflow-hidden">
        {/* Desktop sidebar */}
        <div
          className={`hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-out md:block ${
            desktopOpen ? "w-72" : "w-0"
          }`}
        >
          {sidebar(() => setDesktopOpen(false))}
        </div>

        {/* Mobile drawer */}
        <div
          className={`fixed inset-0 z-40 md:hidden ${mobileOpen ? "" : "pointer-events-none"}`}
          aria-hidden={!mobileOpen}
        >
          <div
            className={`absolute inset-0 bg-black/40 transition-opacity ${mobileOpen ? "opacity-100" : "opacity-0"}`}
            onClick={() => setMobileOpen(false)}
          />
          <div
            className={`absolute inset-y-0 left-0 shadow-2xl transition-transform duration-200 ease-out ${
              mobileOpen ? "translate-x-0" : "-translate-x-full"
            }`}
          >
            {sidebar(() => setMobileOpen(false))}
          </div>
        </div>

        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-1 px-3">
            <IconButton
              label="Open sidebar"
              side="bottom"
              size="md"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <PanelLeftOpen className="size-4.5" />
            </IconButton>
            {!desktopOpen && (
              <IconButton
                label="Open sidebar"
                side="bottom"
                size="md"
                className="hidden md:flex"
                onClick={() => setDesktopOpen(true)}
              >
                <PanelLeftOpen className="size-4.5" />
              </IconButton>
            )}
            <h1 className="min-w-0 flex-1 truncate px-2 text-sm font-medium">
              {active?.title ?? "New chat"}
            </h1>
            <IconButton label="New chat" side="bottom" size="md" onClick={newChat}>
              <SquarePen className="size-4.5" />
            </IconButton>
          </header>

          {ready && activeId ? (
            <Chat
              key={activeId}
              id={activeId}
              initialMessages={active?.messages ?? []}
              onPersist={save}
              mode={mode}
            />
          ) : (
            <div className="flex-1" />
          )}
        </main>
      </div>
    </TooltipProvider>
  );
}
