"use client";

import type { QuizSummary } from "@gen-ai/api/quiz-types";
import { Check } from "lucide-react";
import Link from "next/link";

import { Markdown } from "src/components/markdown";
import { PageHeader, PageShell } from "src/components/page";

import { quizApi, useLoad } from "./quiz-api";
import { ago, Chip, ErrorNote, Progress, type Tone } from "./quiz-ui";

function status(q: QuizSummary): { label: string; tone: Tone } {
  if (q.reviewed > 0) return { label: `Reviewed ${q.reviewed}/${q.total}`, tone: "good" };
  if (q.submittedAt) return { label: "Waiting for review", tone: "accent" };
  if (q.answered === 0) return { label: "Not started", tone: "muted" };
  return { label: "In progress", tone: "warn" };
}

export function QuizHome() {
  const quizzes = useLoad(quizApi.list);
  const recs = useLoad(quizApi.recommendations);

  const dismiss = async (id: number) => {
    await quizApi.dismiss(id);
    recs.reload();
  };

  return (
    <PageShell back={{ href: "/", label: "Back to chat" }}>
      <PageHeader eyebrow="Learning" title="Check-ins">
        Answer in your own words. “Check now” grades an answer on the spot; when you finish a quiz,
        mark it done and ask Claude for a full review. Next steps show up here.
      </PageHeader>

      {recs.data && recs.data.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
            Next steps
          </h2>
          <div className="grid gap-3">
            {recs.data.map((r) => (
              <article
                key={r.id}
                className="rounded-2xl border border-l-[3px] border-border border-l-accent bg-surface p-5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold">{r.title}</h3>
                  <button
                    type="button"
                    onClick={() => void dismiss(r.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-muted transition hover:bg-subtle hover:text-foreground"
                  >
                    <Check className="size-3.5" />
                    Done
                  </button>
                </div>
                <div className="mt-2">
                  <Markdown text={r.body} />
                </div>
                <p className="mt-3 text-xs text-muted">{ago(r.createdAt)}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Quizzes</h2>
        {quizzes.error && <ErrorNote message={quizzes.error} />}
        {!quizzes.data && !quizzes.error && (
          <div className="h-32 animate-pulse rounded-2xl bg-subtle" />
        )}
        <div className="grid gap-3">
          {quizzes.data?.map((q) => {
            const s = status(q);
            return (
              <Link
                key={q.id}
                href={`/quiz/${q.id}`}
                className="block rounded-2xl border border-border bg-surface p-5 shadow-xs transition hover:border-accent/60"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold">{q.title}</h3>
                  <Chip tone={s.tone}>{s.label}</Chip>
                </div>
                <p className="mt-1.5 mb-4 text-sm text-muted">{q.description}</p>
                <Progress value={q.answered} total={q.total} />
              </Link>
            );
          })}
        </div>
      </section>
    </PageShell>
  );
}
