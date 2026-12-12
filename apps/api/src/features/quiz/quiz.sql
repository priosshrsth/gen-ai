-- Idempotent: runs on every server start and `bun run db:setup`.

create table if not exists quizzes (
  id          text primary key,
  title       text not null,
  description text not null default '',
  position    int not null,
  retired     boolean not null default false,
  updated_at  timestamptz not null default now()
);

create table if not exists questions (
  id         text primary key,               -- `${quiz_id}.${slug}`
  quiz_id    text not null references quizzes (id),
  section    text not null,
  position   int not null,                   -- order within the quiz
  kind       text not null check (kind in ('text', 'choice')),
  prompt     text not null,
  options    jsonb,                          -- choice questions only
  refs       jsonb not null default '[]',    -- files the question is about
  retired    boolean not null default false, -- removed from code; answers are kept
  updated_at timestamptz not null default now()
);

-- One current answer per question; autosaved as the user types.
create table if not exists answers (
  question_id text primary key references questions (id),
  body        text not null default '',      -- free text (text answers, or a note on a choice)
  choice      text,                          -- choice questions
  confidence  smallint check (confidence between 1 and 3), -- 1 guess, 2 fairly sure, 3 sure
  dont_know   boolean not null default false,
  updated_at  timestamptz not null default now()
);

-- "I'm done with this quiz": the signal that it's ready for review.
create table if not exists submissions (
  id           bigserial primary key,
  quiz_id      text not null references quizzes (id),
  submitted_at timestamptz not null default now()
);

-- Review of one answer. answer_snapshot keeps what was reviewed, since answers can be edited later.
create table if not exists feedback (
  id              bigserial primary key,
  question_id     text not null references questions (id),
  verdict         text not null check (verdict in ('solid', 'partial', 'gap')),
  notes           text not null,             -- markdown
  lesson          text,                      -- lesson id/path that covers it, if any
  answer_snapshot text not null,
  created_at      timestamptz not null default now()
);
create index if not exists feedback_question_idx on feedback (question_id, created_at desc);

-- What to do next, shown on the home page. Newest first; dismissed ones are hidden.
create table if not exists recommendations (
  id         bigserial primary key,
  title      text not null,
  body       text not null,                  -- markdown
  dismissed  boolean not null default false,
  created_at timestamptz not null default now()
);
