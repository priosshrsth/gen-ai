import { describe, expect, test } from "bun:test";

import { bracketCitations, citationMismatches, fixCitations, stripImages } from "./cite-check";
import { verifyAnswer } from "./verify-answer";

// find_figures output in the formatted-text form the tools return.
const figures = `FIGURES MENTIONED IN REPORTS (2 results — mentioned amounts, NOT a complete accounting total):
- [2022 annual report, p. 6] $11,000,000 (raised | TPWF money)
  Raised for Phase I of the Texas Game Warden Training Center.
  Quote: "$11 million needed for Phase I"
- [2022 annual report, p. 7] $3,000,000 (raised | CUMULATIVE: 2017–2022)
  Gear Up for Game Wardens has raised over $3 million since 2017.
  Quote: "the program has raised over $3 million"`;

const searchBoth = `${figures}
- [2022 annual report, p. 19] $3,000,000 (invested | CUMULATIVE: 2017–2022)
  Invested in specialty equipment through Gear Up.
  Quote: "TPWF has invested more than $3 million in specialty equipment"`;

const totals = `FINANCIAL STATEMENTS — 2024–2025 (2 years with statements) (all statements are condensed and UNAUDITED)
Totals: Revenue $47,051,980 | Expenses $43,802,268

FY 2025 [2025 annual report, p. 11] (condensed, unaudited):
  Revenue: $27,699,401 (contributions: $18,613,828)`;

describe("fixCitations", () => {
  test("moves a citation to the one page that has the sentence's number", () => {
    const answer = "Gear Up has raised over $3 million since 2017 [2022 annual report, p. 6].";
    const { text, moved } = fixCitations(answer, [figures]);
    expect(text).toBe("Gear Up has raised over $3 million since 2017 [2022 annual report, p. 7].");
    expect(moved).toEqual([
      {
        claim: answer,
        from: "[2022 annual report, p. 6]",
        to: "[2022 annual report, p. 7]",
        numbers: ["$3 million"],
      },
    ]);
  });

  test("leaves a correct citation alone", () => {
    const answer = "Phase I needed $11 million [2022 annual report, p. 6].";
    expect(fixCitations(answer, [figures]).text).toBe(answer);
    expect(citationMismatches(answer, [figures])).toEqual([]);
  });

  test("doesn't guess when two pages have the number, and reports both", () => {
    const answer = "Gear Up has raised over $3 million [2022 annual report, p. 6].";
    expect(fixCitations(answer, [searchBoth]).moved).toEqual([]);
    expect(citationMismatches(answer, [searchBoth])).toEqual([
      {
        claim: answer,
        cites: ["[2022 annual report, p. 6]"],
        numbers: ["$3 million"],
        foundOn: ["[2022 annual report, p. 7]", "[2022 annual report, p. 19]"],
      },
    ]);
  });
});

describe("citationMismatches", () => {
  test("a computed range total cited to one year's page is fine", () => {
    const answer = "Revenue over 2024–2025 was $47,051,980 [2025 annual report, p. 11].";
    expect(citationMismatches(answer, [totals])).toEqual([]);
  });

  test("verifyAnswer reports the mismatch as a citation problem", () => {
    const v = verifyAnswer("Gear Up has raised over $3 million [2022 annual report, p. 6].", [
      searchBoth,
    ]);
    expect(v.unverifiedCitations).toEqual([
      "[2022 annual report, p. 6] for $3 million: not on the cited page (it is on [2022 annual report, p. 7] and [2022 annual report, p. 19])",
    ]);
  });
});

test("an answer with figures but no citations gets a Sources line", () => {
  const out = "FY 2019 [2019 annual report, p. 9]: Revenue: $14,292,603 | Expenses: $10,885,867";
  const { text } = fixCitations("| 2019 | $14,292,603 | $10,885,867 |", [out]);
  expect(text).toContain("Sources (pages that print these figures): [2019 annual report, p. 9]");
  expect(fixCitations("About $14 million.", [out]).text).toBe("About $14 million.");
});

test("a citation to a page the tools never returned is dropped when a real one backs the sentence", () => {
  const out = "[2019 annual report, p. 6]: The Sartwelle acquisition covers 453 acres.";
  const answer = "Sartwelle: 453 acres [2019 annual report, p. 6] [2019 annual report, p. 9].";
  expect(fixCitations(answer, [out]).text).toBe("Sartwelle: 453 acres [2019 annual report, p. 6].");
  // Without a real backing citation, it stays (and is flagged elsewhere).
  const alone = "Sartwelle: 453 acres [2019 annual report, p. 9].";
  expect(fixCitations(alone, [out]).text).toBe(alone);
});

test("parenthesized references become bracketed citations", () => {
  expect(bracketCitations("Revenue was $1 (2018 annual report, p. 9).")).toBe(
    "Revenue was $1 [2018 annual report, p. 9].",
  );
  expect(bracketCitations("(2018 Annual Report, page 9; 2019 annual report, p. 3)")).toBe(
    "[2018 annual report, p. 9; 2019 annual report, p. 3]",
  );
  expect(bracketCitations("(see the 2018 annual report)")).toBe("(see the 2018 annual report)");
});

test("image placeholders are removed from answers", () => {
  expect(stripImages("Here it is:\n\n![Revenue chart](chart_placeholder)\n\nKey points")).toBe(
    "Here it is:\n\n\nKey points",
  );
});
