"use client";

import type { QuizDetail } from "@gen-ai/api/quiz-types";
import { useCallback, useEffect, useState } from "react";

import { Markdown } from "src/components/markdown";
import { PageHeader, PageShell } from "src/components/page";

import { quizApi, useLoad } from "./quiz-api";
import { ago, ErrorNote, isAnswered, Progress } from "./quiz-ui";
import { QuestionCard } from "./question-card";

const back = { href: "/quiz", label: "All check-ins" };

export function QuizPage({ id }: { id: string }) {
  const load = useCallback(() => quizApi.get(id), [id]);
  const quiz = useLoad(load);

  if (quiz.error)
    return (
      <PageShell back={back}>
        <ErrorNote message={quiz.error} />
      </PageShell>
    );
  const data = quiz.data;
  if (!data)
    return (
      <PageShell back={back}>
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl bg-subtle" />
          ))}
        </div>
      </PageShell>
    );
  return (
    <QuizForm quiz={data} onSubmitted={(submittedAt) => quiz.setData({ ...data, submittedAt })} />
  );
}

function QuizForm({ quiz, onSubmitted }: { quiz: QuizDetail; onSubmitted: (at: string) => void }) {
  const [answered, setAnswered] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setAnswered(Object.fromEntries(quiz.questions.map((q) => [q.id, isAnswered(q.answer)])));
  }, [quiz.questions]);

  const onAnswered = useCallback((qid: string, value: boolean) => {
    setAnswered((prev) => (prev[qid] === value ? prev : { ...prev, [qid]: value }));
  }, []);

  const total = quiz.questions.length;
  const done = Object.values(answered).filter(Boolean).length;

  const submit = async () => {
    const empty = total - done;
    if (empty > 0 && !window.confirm(`${empty} questions are still empty. Submit anyway?`)) return;
    setSubmitting(true);
    try {
      onSubmitted((await quizApi.submit(quiz.id)).submittedAt);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell back={back}>
      <PageHeader eyebrow="Check-in" title={quiz.title}>
        <Markdown text={quiz.description} />
      </PageHeader>

      <ol className="grid gap-4">
        {quiz.questions.map((question, i) => (
          <li key={question.id}>
            {question.section !== quiz.questions[i - 1]?.section && (
              <h2 className={`mb-3 text-lg font-semibold tracking-tight ${i > 0 ? "mt-8" : ""}`}>
                {question.section}
              </h2>
            )}
            <QuestionCard number={i + 1} question={question} onAnswered={onAnswered} />
          </li>
        ))}
      </ol>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-background/85 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2">
          <Progress value={done} total={total} />
          <div className="flex items-center gap-3">
            {quiz.submittedAt && (
              <span className="text-xs text-muted">Submitted {ago(quiz.submittedAt)}</span>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submit()}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-foreground shadow-xs transition hover:opacity-90 disabled:opacity-60"
            >
              {quiz.submittedAt ? "Submit again" : "Done, ready for review"}
            </button>
          </div>
        </div>
        {quiz.submittedAt && (
          <p className="mx-auto mt-2 max-w-3xl text-xs text-muted">
            For a full review with next steps, ask Claude in your terminal:{" "}
            <code className="rounded bg-subtle px-1.5 py-0.5 font-mono">
              review my {quiz.id} quiz
            </code>
          </p>
        )}
      </div>
    </PageShell>
  );
}
