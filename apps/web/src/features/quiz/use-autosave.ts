"use client";

import type { AnswerInput } from "@gen-ai/api/quiz-types";
import { useCallback, useEffect, useRef, useState } from "react";

import { quizApi } from "./quiz-api";

export type SaveState = "idle" | "saving" | "saved" | "error";

const DEBOUNCE_MS = 700;

/**
 * Saves an answer shortly after the last change, on `flush()` (e.g. blur), and when the page
 * is left. A failed save is kept and retried on the next change or flush.
 */
export function useAutosave(questionId: string) {
  const [state, setState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const pending = useRef<AnswerInput | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Saves now. Resolves to false if the save failed (it stays pending for a retry). */
  const flush = useCallback(
    async (keepalive = false): Promise<boolean> => {
      clearTimeout(timer.current);
      const answer = pending.current;
      if (!answer) return true;
      pending.current = null;
      setState("saving");
      try {
        await quizApi.saveAnswer(questionId, answer, keepalive);
        setSavedAt(new Date().toISOString());
        setState(pending.current ? "saving" : "saved");
        return true;
      } catch {
        pending.current ??= answer;
        setState("error");
        return false;
      }
    },
    [questionId],
  );

  const schedule = useCallback(
    (answer: AnswerInput) => {
      pending.current = answer;
      setState("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), DEBOUNCE_MS);
    },
    [flush],
  );

  useEffect(() => {
    const onHide = () => void flush(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void flush(true); // navigating to another page in the app
    };
  }, [flush]);

  return { state, savedAt, schedule, flush };
}
