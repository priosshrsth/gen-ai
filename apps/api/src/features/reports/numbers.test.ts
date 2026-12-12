import { expect, test } from "bun:test";

import { answerNumbers, parseNumbers } from "./numbers";

test("ordinals are not numbers to check", () => {
  const values = parseNumbers(
    "On its 25th anniversary, 1st and 3rd, TPWF had invested $170 million.",
  ).map((n) => n.value);
  expect(values).toEqual([170_000_000]);
});

test("a number followed by other text is still parsed", () => {
  expect(parseNumbers("25 thousand acres").map((n) => n.value)).toEqual([25_000]);
});

test('"$50+ million" is fifty million', () => {
  expect(parseNumbers("$50+ million and $280M+").map((n) => n.value)).toEqual([
    50_000_000, 280_000_000,
  ]);
});

test('"about $25,000" is as precise as its rounding', () => {
  const [about] = parseNumbers("about $25,000 more");
  expect(about?.tolerance).toBe(500);
  const [exact] = parseNumbers("$25,000 more");
  expect(exact?.tolerance).toBeLessThan(1);
});

test("a range's scale applies to both ends", () => {
  expect(answerNumbers("liabilities of $1.4–$10.6 million").map((n) => n.value)).toEqual([
    1_400_000, 10_600_000,
  ]);
  expect(answerNumbers("$275 to $280 million").map((n) => n.value)).toEqual([
    275_000_000, 280_000_000,
  ]);
});

test("a year before an amount is not a range", () => {
  expect(answerNumbers("a dip in FY 2018 to $59.2 million").map((n) => n.value)).toEqual([
    59_200_000,
  ]);
});

test("form and statute names are not amounts", () => {
  expect(answerNumbers("Form 990 filings and 501(c)(3) status")).toEqual([]);
});
