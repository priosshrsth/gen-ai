import type { SQL } from "bun";
import z from "zod";

import { sql } from "#src/lib/db";

import type { Feedback } from "./quiz.types";

// Reviewing answers: a markdown report for Claude to read, and importing its review back.
// Used by scripts/quiz-report.ts and scripts/quiz-feedback.ts.

const CONFIDENCE: Record<number, string> = { 1: "guess", 2: "fairly sure", 3: "sure" };
const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "never");

type AnswerFields = { body: string; choice: string | null; dont_know: boolean };

/** The text a review is based on, stored with the feedback. */
export function answerSnapshot(a: AnswerFields): string {
  if (a.dont_know) return "(no idea)";
  return [a.choice, a.body.trim()].filter(Boolean).join(" — ") || "(empty)";
}

type ReportRow = AnswerFields & {
  id: string;
  section: string;
  prompt: string;
  refs: string[];
  confidence: number | null;
  updated_at: Date | null;
  verdict: string | null;
  notes: string | null;
  reviewed_at: Date | null;
};

const needsReview = (r: ReportRow) =>
  r.updated_at !== null && (r.reviewed_at === null || r.updated_at > r.reviewed_at);

function questionBlock(r: ReportRow): string[] {
  const lines = [`### \`${r.id}\``, `**Q:** ${r.prompt}`];
  if (r.refs.length) lines.push(`Refs: ${r.refs.join(", ")}`);
  if (!r.updated_at) return [...lines, "**A:** (unanswered)", ""];
  const conf = r.confidence ? ` _(${CONFIDENCE[r.confidence]})_` : "";
  lines.push(`**A${conf}:** ${answerSnapshot(r)}`);
  if (r.verdict && r.reviewed_at) {
    const stale = r.updated_at > r.reviewed_at ? " — answer changed since" : "";
    lines.push(`**Last feedback (${r.verdict}, ${fmt(r.reviewed_at)}${stale}):** ${r.notes}`);
  }
  return [...lines, ""];
}

/** Answers as markdown. `unreviewedOnly`: answers with no feedback, or edited since. */
export async function quizReport(opts: {
  quizId?: string;
  unreviewedOnly?: boolean;
}): Promise<string> {
  const quizId = opts.quizId ?? null;
  const quizzes = await sql<{ id: string; title: string; submitted_at: Date | null }[]>`
    select q.id, q.title,
      (select max(submitted_at) from submissions s where s.quiz_id = q.id) as submitted_at
    from quizzes q
    where not q.retired and (${quizId}::text is null or q.id = ${quizId})
    order by q.position`;
  if (quizzes.length === 0) return quizId ? `No quiz "${quizId}".` : "No quizzes.";

  const out: string[] = [];
  for (const quiz of quizzes) {
    const rows = await sql<ReportRow[]>`
      select qs.id, qs.section, qs.prompt, qs.refs,
        a.body, a.choice, a.confidence, a.dont_know, a.updated_at,
        f.verdict, f.notes, f.created_at as reviewed_at
      from questions qs
      left join answers a on a.question_id = qs.id
      left join lateral (
        select * from feedback f where f.question_id = qs.id order by created_at desc limit 1
      ) f on true
      where qs.quiz_id = ${quiz.id} and not qs.retired
      order by qs.position`;
    const shown = opts.unreviewedOnly ? rows.filter(needsReview) : rows;
    if (opts.unreviewedOnly && shown.length === 0) continue;

    out.push(`# ${quiz.title} (\`${quiz.id}\`)`, `Submitted: ${fmt(quiz.submitted_at)}`, "");
    let section = "";
    for (const r of shown) {
      if (r.section !== section) out.push(`## ${(section = r.section)}`, "");
      out.push(...questionBlock(r));
    }
  }
  return out.length ? out.join("\n") : "Nothing to review.";
}

export const QuizReview = z.object({
  feedback: z
    .array(
      z.object({
        questionId: z.string(),
        verdict: z.enum(["solid", "partial", "gap"]),
        notes: z.string().min(1),
        lesson: z.string().optional(),
      }),
    )
    .default([]),
  recommendations: z
    .array(z.object({ title: z.string().min(1), body: z.string().min(1) }))
    .default([]),
});
export type QuizReview = z.infer<typeof QuizReview>;

type FeedbackInput = QuizReview["feedback"][number];

async function insertFeedback(tx: SQL, f: FeedbackInput): Promise<Feedback> {
  const [q] = await tx<(Partial<AnswerFields> & { id: string; answered: boolean })[]>`
    select qs.id, a.question_id is not null as answered, a.body, a.choice, a.dont_know
    from questions qs left join answers a on a.question_id = qs.id
    where qs.id = ${f.questionId}`;
  if (!q) throw new Error(`Unknown question: ${f.questionId}`);
  const snapshot = q.answered
    ? answerSnapshot({ body: q.body ?? "", choice: q.choice ?? null, dont_know: !!q.dont_know })
    : "(unanswered)";
  const [row] = await tx<{ created_at: Date }[]>`
    insert into feedback (question_id, verdict, notes, lesson, answer_snapshot)
    values (${f.questionId}, ${f.verdict}, ${f.notes}, ${f.lesson ?? null}, ${snapshot})
    returning created_at`;
  if (!row) throw new Error("Feedback insert returned no row");
  return {
    verdict: f.verdict,
    notes: f.notes,
    lesson: f.lesson ?? null,
    answerSnapshot: snapshot,
    createdAt: row.created_at.toISOString(),
  };
}

/** Saves feedback (with a snapshot of the answer it reviews) and recommendations, atomically. */
export async function importReview(review: QuizReview): Promise<void> {
  await sql.begin(async (tx) => {
    for (const f of review.feedback) await insertFeedback(tx, f);
    for (const r of review.recommendations)
      await tx`insert into recommendations (title, body) values (${r.title}, ${r.body})`;
  });
}

/** Saves one piece of feedback (a live check) and returns it as the quiz page shows it. */
export async function saveFeedback(f: FeedbackInput): Promise<Feedback> {
  return sql.begin((tx) => insertFeedback(tx, f));
}
