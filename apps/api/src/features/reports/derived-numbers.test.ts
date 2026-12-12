import { expect, test } from "bun:test";

import { verifyAnswer } from "./verify-answer";

const SOURCE =
  "FY 2025 [2025 annual report, p. 11]: Contributions: $18,613,828 | individuals: $3,867,243 | foundations: $7,884,601 | corporations: $3,892,310";

test("a correct difference and a correct share pass, and the note shows the arithmetic", () => {
  const answer =
    "Corporations ($3,892,310) gave $25,067 more than individuals ($3,867,243). The three sources, $7,884,601 with the other two, total $15,644,154, which is 84.0% of contributions [2025 annual report, p. 11].";
  const v = verifyAnswer(answer, [SOURCE]);
  expect(v.unverifiedNumbers).toEqual([]);
  expect(v.calculated?.join(" ")).toContain("3,892,310 − 3,867,243");
});

test("wrong arithmetic is still flagged", () => {
  const answer =
    "Individuals gave $3,867,243 and corporations $3,892,310, a gap of $31,067; together they total $15,644,154, or 83.1% [2025 annual report, p. 11].";
  const v = verifyAnswer(answer, [SOURCE]);
  expect(v.unverifiedNumbers).toContain("$31,067");
  expect(v.unverifiedNumbers).toContain("83.1%");
});

test("a rounded figure is never accepted as arithmetic", () => {
  const v = verifyAnswer(
    "Individuals and foundations gave about $12 million [2025 annual report, p. 11].",
    [SOURCE],
  );
  expect(v.unverifiedNumbers).toEqual(["$12 million"]);
});

test("a percent range is read as percents", () => {
  const v = verifyAnswer("Programs took 90–96% of spending.", [
    "Program share: lowest 90.0%, highest 96.0%",
  ]);
  expect(v.unverifiedNumbers).toEqual([]);
});
