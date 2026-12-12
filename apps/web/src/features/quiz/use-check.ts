"use client";

import type { CheckEvent, Feedback, Verdict } from "@gen-ai/api/quiz-types";
import { useCallback, useEffect, useRef, useState } from "react";

import { quizApi } from "./quiz-api";

// One live check of an answer: Claude's verdict, notes and follow-up as they stream in.
// Each event from the API updates one field.

export type CheckState = {
  running: boolean;
  status: string;
  verdict: Verdict | null;
  notes: string;
  coach: string;
  feedback: Feedback | null; // set once saved
  error: string | null;
};

const IDLE: CheckState = {
  running: false,
  status: "",
  verdict: null,
  notes: "",
  coach: "",
  feedback: null,
  error: null,
};

function apply(s: CheckState, e: CheckEvent): CheckState {
  switch (e.type) {
    case "status":
      return { ...s, status: e.message };
    case "verdict":
      return { ...s, verdict: e.verdict };
    case "notes":
      return { ...s, notes: s.notes + e.delta };
    case "feedback":
      return { ...s, feedback: e.feedback, verdict: e.feedback.verdict, notes: e.feedback.notes };
    case "coach":
      return { ...s, coach: s.coach + e.delta, status: "Claude is suggesting a next step…" };
    case "error":
      return { ...s, error: e.message };
    case "done":
      return { ...s, running: false, status: "" };
  }
}

/**
 * `save` must persist the current answer first: the API grades the saved one.
 * `feedback` is the newest: from this check once saved, else `savedFeedback` (from page load).
 */
export function useCheck(
  questionId: string,
  save: () => Promise<boolean>,
  savedFeedback: Feedback | null,
) {
  const [state, setState] = useState<CheckState | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []); // leaving the page stops the check

  const start = useCallback(async () => {
    abort.current?.abort();
    const controller = (abort.current = new AbortController());
    setState({ ...IDLE, running: true, status: "Saving your answer…" });
    if (!(await save())) {
      setState({ ...IDLE, error: "Couldn’t save your answer, so it can’t be checked yet." });
      return;
    }
    try {
      await quizApi.check(questionId, (e) => setState((s) => s && apply(s, e)), controller.signal);
    } catch (e) {
      if (controller.signal.aborted) return;
      setState((s) => ({ ...(s ?? IDLE), error: e instanceof Error ? e.message : String(e) }));
    } finally {
      if (abort.current === controller) setState((s) => s && { ...s, running: false, status: "" });
    }
  }, [questionId, save]);

  const stop = useCallback(() => {
    abort.current?.abort();
    setState((s) => s && { ...s, running: false, status: "" });
  }, []);

  const feedback = state?.feedback ?? savedFeedback;
  return { state, running: !!state?.running, feedback, start, stop };
}
