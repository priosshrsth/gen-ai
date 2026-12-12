import type {
  AnswerInput,
  CheckEvent,
  QuizDetail,
  QuizSummary,
  Recommendation,
} from "@gen-ai/api/quiz-types";
import { useCallback, useEffect, useState } from "react";

import { clientEnv } from "src/config/client.env";
import { readSSE } from "src/lib/read-sse";

// Thin client for the API's /quiz routes (apps/api/src/features/quiz/quiz.routes.ts).

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(new URL(path, clientEnv.NEXT_PUBLIC_API_URL), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const quizApi = {
  list: () => request<QuizSummary[]>("/quiz"),
  get: (id: string) => request<QuizDetail>(`/quiz/${encodeURIComponent(id)}`),
  submit: (id: string) =>
    request<{ submittedAt: string }>(`/quiz/${encodeURIComponent(id)}/submit`, { method: "POST" }),
  // keepalive: the last save still completes when the page is closed mid-edit.
  saveAnswer: (questionId: string, answer: AnswerInput, keepalive = false) =>
    request<{ ok: true }>(`/quiz/answers/${encodeURIComponent(questionId)}`, {
      method: "PUT",
      body: JSON.stringify(answer),
      keepalive,
    }),
  check: (questionId: string, onEvent: (e: CheckEvent) => void, signal: AbortSignal) =>
    readSSE(
      `/quiz/answers/${encodeURIComponent(questionId)}/check`,
      { method: "POST", signal },
      onEvent,
    ),
  recommendations: () => request<Recommendation[]>("/quiz/recommendations"),
  dismiss: (id: number) =>
    request<{ ok: true }>(`/quiz/recommendations/${id}/dismiss`, { method: "POST" }),
};

/** Loads once on mount; `reload` refetches, `setData` replaces it locally. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const reload = useCallback(() => {
    load().then(
      (data) => setState({ data }),
      (e: unknown) => setState({ error: e instanceof Error ? e.message : String(e) }),
    );
  }, [load]);
  useEffect(reload, [reload]);
  const setData = useCallback((data: T) => setState({ data }), []);
  return { ...state, reload, setData };
}
