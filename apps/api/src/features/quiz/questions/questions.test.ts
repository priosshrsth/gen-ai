import { expect, test } from "bun:test";

import { questionId } from "./define";
import { quizzes } from "./index";

const allQuestions = () =>
  quizzes.flatMap((quiz) =>
    quiz.sections.flatMap((section) => section.questions.map((question) => ({ quiz, question }))),
  );

test("quiz and question ids are unique slugs", () => {
  const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  const quizIds = quizzes.map((q) => q.id);
  expect(new Set(quizIds).size).toBe(quizIds.length);
  for (const id of quizIds) expect(id).toMatch(slug);

  const ids = allQuestions().map(({ quiz, question }) => {
    expect(question.id).toMatch(slug);
    return questionId(quiz, question);
  });
  expect(new Set(ids).size).toBe(ids.length);
});

test("choice questions have at least two options", () => {
  for (const { question } of allQuestions())
    if (question.kind === "choice") expect(question.options.length).toBeGreaterThanOrEqual(2);
});

test("refs point at files that exist", async () => {
  const repoRoot = new URL("../../../../../../", import.meta.url);
  for (const { question } of allQuestions())
    for (const ref of question.refs ?? [])
      expect(await Bun.file(new URL(ref, repoRoot)).exists()).toBe(true);
});

test("every question has a grading rubric", () => {
  // Without one, live checks decide what "correct" means themselves and grade inconsistently.
  const missing = allQuestions()
    .filter(({ question }) => !question.rubric?.trim())
    .map(({ quiz, question }) => questionId(quiz, question));
  expect(missing).toEqual([]);
});
