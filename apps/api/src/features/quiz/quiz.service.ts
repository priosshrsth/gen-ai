import { sql } from "#src/lib/db";

import { questionId, type Quiz } from "./questions/define";
import { answerSnapshot } from "./quiz-review.service";
import { findQuestion, quizzes } from "./questions/index";
import type {
  Answer,
  AnswerInput,
  Feedback,
  QuestionView,
  QuizDetail,
  QuizSummary,
  Recommendation,
  Verdict,
} from "./quiz.types";

// Quiz data in Postgres (CedarDB). Plain functions: called by quiz.routes.ts and the review scripts.

const SCHEMA_FILE = new URL("./quiz.sql", import.meta.url).pathname;

/** Creates the tables if missing and syncs the quizzes defined in code. Idempotent. */
export async function setupQuizDb(): Promise<void> {
  await sql.file(SCHEMA_FILE);
  await syncQuizzes(quizzes);
}

/** Upserts the quizzes defined in code; anything no longer in code is marked retired. */
export async function syncQuizzes(definitions: Quiz[]): Promise<void> {
  await sql.begin(async (tx) => {
    const quizIds: string[] = [];
    const questionIds: string[] = [];

    for (const [quizPos, quiz] of definitions.entries()) {
      quizIds.push(quiz.id);
      await tx`
        insert into quizzes (id, title, description, position)
        values (${quiz.id}, ${quiz.title}, ${quiz.description}, ${quizPos})
        on conflict (id) do update set
          title = excluded.title, description = excluded.description,
          position = excluded.position, retired = false, updated_at = now()`;

      const questions = quiz.sections.flatMap((s) => s.questions.map((q) => ({ s, q })));
      for (const [pos, { s, q }] of questions.entries()) {
        const id = questionId(quiz, q);
        questionIds.push(id);
        const options = q.kind === "choice" ? sql.json([...q.options]) : null;
        await tx`
          insert into questions (id, quiz_id, section, position, kind, prompt, options, refs)
          values (${id}, ${quiz.id}, ${s.title}, ${pos}, ${q.kind}, ${q.prompt},
                  ${options}, ${sql.json(q.refs ?? [])})
          on conflict (id) do update set
            quiz_id = excluded.quiz_id, section = excluded.section, position = excluded.position,
            kind = excluded.kind, prompt = excluded.prompt, options = excluded.options,
            refs = excluded.refs, retired = false, updated_at = now()`;
      }
    }

    await tx`update quizzes set retired = true where not (id = any(${quizIds}::text[]))`;
    await tx`update questions set retired = true where not (id = any(${questionIds}::text[]))`;
  });
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

type SummaryRow = {
  id: string;
  title: string;
  description: string;
  total: number;
  answered: number;
  reviewed: number;
  submitted_at: Date | null;
};

export async function listQuizzes(): Promise<QuizSummary[]> {
  const rows = await sql<SummaryRow[]>`
    select q.id, q.title, q.description,
      count(qs.id)::int as total,
      count(qs.id) filter (
        where a.dont_know or a.choice is not null or btrim(a.body) <> '')::int as answered,
      count(f.question_id)::int as reviewed,
      (select max(s.submitted_at) from submissions s where s.quiz_id = q.id) as submitted_at
    from quizzes q
    join questions qs on qs.quiz_id = q.id and not qs.retired
    left join answers a on a.question_id = qs.id
    left join lateral (
      select f.question_id from feedback f where f.question_id = qs.id limit 1
    ) f on true
    where not q.retired
    group by q.id, q.title, q.description, q.position
    order by q.position`;
  return rows.map(({ submitted_at, ...r }) => ({ ...r, submittedAt: iso(submitted_at) }));
}

type QuestionRow = {
  id: string;
  section: string;
  kind: "text" | "choice";
  prompt: string;
  options: string[] | null;
  refs: string[];
  answered: boolean;
  body: string;
  choice: string | null;
  confidence: 1 | 2 | 3 | null;
  dont_know: boolean;
  updated_at: Date;
  verdict: Verdict | null;
  notes: string;
  lesson: string | null;
  answer_snapshot: string;
  reviewed_at: Date;
};

function toAnswer(r: QuestionRow): Answer | null {
  if (!r.answered) return null;
  return {
    body: r.body,
    choice: r.choice,
    confidence: r.confidence,
    dontKnow: r.dont_know,
    updatedAt: r.updated_at.toISOString(),
  };
}

function toFeedback(r: QuestionRow): Feedback | null {
  if (!r.verdict) return null;
  return {
    verdict: r.verdict,
    notes: r.notes,
    lesson: r.lesson,
    answerSnapshot: r.answer_snapshot,
    createdAt: r.reviewed_at.toISOString(),
  };
}

export async function getQuiz(id: string): Promise<QuizDetail | null> {
  const [quiz] = await sql<Omit<SummaryRow, "total" | "answered" | "reviewed">[]>`
    select q.id, q.title, q.description,
      (select max(s.submitted_at) from submissions s where s.quiz_id = q.id) as submitted_at
    from quizzes q where q.id = ${id} and not q.retired`;
  if (!quiz) return null;

  const rows = await sql<QuestionRow[]>`
    select qs.id, qs.section, qs.kind, qs.prompt, qs.options, qs.refs,
      a.question_id is not null as answered,
      a.body, a.choice, a.confidence, a.dont_know, a.updated_at,
      f.verdict, f.notes, f.lesson, f.answer_snapshot, f.created_at as reviewed_at
    from questions qs
    left join answers a on a.question_id = qs.id
    left join lateral (
      select * from feedback f where f.question_id = qs.id order by f.created_at desc limit 1
    ) f on true
    where qs.quiz_id = ${id} and not qs.retired
    order by qs.position`;

  const questions: QuestionView[] = rows.map((r) => ({
    id: r.id,
    section: r.section,
    kind: r.kind,
    prompt: r.prompt,
    options: r.options,
    refs: r.refs,
    answer: toAnswer(r),
    feedback: toFeedback(r),
  }));

  const { submitted_at, ...rest } = quiz;
  return { ...rest, submittedAt: iso(submitted_at), questions };
}

/** Returns false when the question doesn't exist (or is retired). */
export async function saveAnswer(id: string, a: AnswerInput): Promise<boolean> {
  const rows = await sql<{ question_id: string }[]>`
    insert into answers (question_id, body, choice, confidence, dont_know)
    select ${id}, ${a.body}, ${a.choice}, ${a.confidence}, ${a.dontKnow}
    where exists (select 1 from questions where id = ${id} and not retired)
    on conflict (question_id) do update set
      body = excluded.body, choice = excluded.choice, confidence = excluded.confidence,
      dont_know = excluded.dont_know, updated_at = now()
    returning question_id`;
  return rows.length > 0;
}

export type CheckTarget = {
  questionId: string;
  prompt: string;
  refs: string[];
  /** The saved answer as one line (see answerSnapshot), or null when unanswered. */
  answer: string | null;
  confidence: string | null;
  /** Grading guidance from the question definition in code (not stored in the DB). */
  rubric: string | null;
};

const CONFIDENCE_LABEL: Record<number, string> = { 1: "guess", 2: "fairly sure", 3: "sure" };

/** What a live check grades: the question and its saved answer. Null for an unknown question. */
export async function getCheckTarget(id: string): Promise<CheckTarget | null> {
  const [r] = await sql<
    {
      prompt: string;
      refs: string[];
      answered: boolean;
      body: string | null;
      choice: string | null;
      confidence: number | null;
      dont_know: boolean | null;
    }[]
  >`
    select qs.prompt, qs.refs, a.question_id is not null as answered,
      a.body, a.choice, a.confidence, a.dont_know
    from questions qs left join answers a on a.question_id = qs.id
    where qs.id = ${id} and not qs.retired`;
  if (!r) return null;
  const a = { body: r.body ?? "", choice: r.choice, dont_know: !!r.dont_know };
  const answered = r.answered && (a.dont_know || a.choice !== null || a.body.trim() !== "");
  return {
    questionId: id,
    prompt: r.prompt,
    refs: r.refs,
    answer: answered ? answerSnapshot(a) : null,
    confidence: r.confidence ? (CONFIDENCE_LABEL[r.confidence] ?? null) : null,
    rubric: findQuestion(id)?.rubric ?? null,
  };
}

/** Marks a quiz ready for review. Returns the timestamp, or null for an unknown quiz. */
export async function submitQuiz(quizId: string): Promise<string | null> {
  const [row] = await sql<{ submitted_at: Date }[]>`
    insert into submissions (quiz_id)
    select ${quizId} where exists (select 1 from quizzes where id = ${quizId} and not retired)
    returning submitted_at`;
  return row ? row.submitted_at.toISOString() : null;
}

export async function listRecommendations(): Promise<Recommendation[]> {
  const rows = await sql<{ id: string; title: string; body: string; created_at: Date }[]>`
    select id, title, body, created_at from recommendations
    where not dismissed order by created_at desc`;
  return rows.map((r) => ({
    id: Number(r.id),
    title: r.title,
    body: r.body,
    createdAt: r.created_at.toISOString(),
  }));
}

export async function dismissRecommendation(id: number): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update recommendations set dismissed = true where id = ${id} returning id`;
  return rows.length > 0;
}
