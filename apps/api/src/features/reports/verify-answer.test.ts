import { describe, expect, test } from "bun:test";

import { verificationNote, verifyAnswer } from "./verify-answer";

// A slice of a real get_financials result for 2018.
const financials = JSON.stringify({
  years: [
    {
      fiscalYear: 2018,
      source: "2018 annual report, p. 17 (unaudited)",
      revenue: {
        total: 15560599,
        lines: [{ label: "Investment Income (Loss)", amount: -2134588 }],
      },
      expenses: { total: 7646705, program: 7403270, programShare: "96.8%" },
    },
  ],
});
const figures = JSON.stringify([
  {
    source: "2018 annual report, p. 6",
    value: 1500000,
    unit: "USD",
    quote: "Within a few short months $1.5 million was raised.",
  },
]);

describe("verifyAnswer", () => {
  test("accepts exact and correctly rounded numbers, and real citations", () => {
    const v = verifyAnswer(
      "In 2018 TPWF received $15,560,599 [2018 annual report, p. 17] and spent $7.6 million, " +
        "96.8% of it on programs. Investment income was −$2,134,588. It raised $1.5 million " +
        "after Hurricane Harvey [2018 annual report, p. 6].",
      [financials, figures],
    );
    expect(v.unverifiedNumbers).toEqual([]);
    expect(v.unverifiedCitations).toEqual([]);
    expect(v.citationsChecked).toBe(2);
  });

  test("flags a misread number (the real failure: a dropped digit)", () => {
    const v = verifyAnswer("Investment income was negative $213,458 in 2018.", [financials]);
    expect(v.unverifiedNumbers).toEqual(["$213,458"]);
  });

  test("flags a wrong rounding and an invented percentage", () => {
    const v = verifyAnswer("It spent $8.1 million, 98% on programs.", [financials]);
    expect(v.unverifiedNumbers).toEqual(["$8.1 million", "98%"]);
  });

  test("flags made-up and range citations", () => {
    const v = verifyAnswer(
      "Spending rose [2015–2019 reports, pp. 15–19]. See also [2018 annual report, p. 99].",
      [financials],
    );
    expect(v.unverifiedCitations).toEqual([
      "[2015–2019 reports, pp. 15–19]",
      "[2018 annual report, p. 99]",
    ]);
  });

  test("flags vague bracketed sources and page references outside a citation", () => {
    const v = verifyAnswer(
      "Totals [data from 2014–2018 financial statements] (sources: 2015–2019 reports, pages 15–17). " +
        "See [the website](https://tpwf.org).",
      [financials],
    );
    expect(v.unverifiedCitations).toEqual([
      "[data from 2014–2018 financial statements]",
      '"pages 15–17" (write citations in square brackets, like [2018 annual report, p. 17])',
    ]);
  });

  test("any bracketed text must be a citation from the tools", () => {
    const v = verifyAnswer("Restated [notes from get_financials].", [financials]);
    expect(v.unverifiedCitations).toEqual(["[notes from get_financials]"]);
  });

  test('flags "audited" but not "unaudited"', () => {
    expect(verifyAnswer("The final audited figures.", []).falseClaims).toHaveLength(1);
    expect(verifyAnswer("The unaudited statements, not audited ones.", []).falseClaims).toEqual([]);
  });

  test("ignores years, list markers and small counts", () => {
    const v = verifyAnswer("1. From 2014 to 2018, over 3 years:\n2. nothing else.", [financials]);
    expect(v.numbersChecked).toBe(0);
  });

  test("an answer with numbers but no tool results is entirely unverified", () => {
    const v = verifyAnswer("TPWF has raised $235 million since 1991.", []);
    expect(v.unverifiedNumbers).toEqual(["$235 million"]);
  });
  test("flags missing unaudited and restatement caveats when financial statements are quoted", () => {
    const fin =
      "FINANCIAL STATEMENTS — 2018–2018 (1 years with statements) (all statements are condensed and UNAUDITED)\n" +
      "FY 2018 [2018 annual report, p. 17] (condensed, unaudited):\n" +
      "  Revenue: $15,560,599\n" +
      "  RESTATED: 2018 was restated. Only these totals differ between reports: ending net assets.";
    const missing = verifyAnswer("In 2018 revenue was $15,560,599 [2018 annual report, p. 17].", [
      fin,
    ]);
    expect(missing.missingCaveats).toHaveLength(2);

    const ok = verifyAnswer(
      "Per the unaudited statements (note that 2018 was restated), 2018 revenue was $15,560,599 [2018 annual report, p. 17].",
      [fin],
    );
    expect(ok.missingCaveats).toEqual([]);
  });
});

describe("verificationNote", () => {
  test("says when everything matched, warns with the items otherwise, and is silent with nothing to check", () => {
    expect(
      verificationNote({
        numbersChecked: 3,
        unverifiedNumbers: [],
        citationsChecked: 1,
        unverifiedCitations: [],
        falseClaims: [],
        missingCaveats: [],
      }),
    ).toContain("✅");
    const warn = verificationNote({
      numbersChecked: 3,
      unverifiedNumbers: ["$213,458"],
      citationsChecked: 0,
      unverifiedCitations: [],
      falseClaims: [],
      missingCaveats: [],
    });
    expect(warn).toContain("⚠️");
    expect(warn).toContain("$213,458");
    expect(
      verificationNote({
        numbersChecked: 0,
        unverifiedNumbers: [],
        citationsChecked: 0,
        unverifiedCitations: [],
        falseClaims: [],
        missingCaveats: [],
      }),
    ).toBe("");
  });
});

test("'audited' is a false claim only when the answer asserts it", () => {
  const src = ["FY 2021 [2021 annual report, p. 11] (condensed, unaudited): Revenue: $13,415,331"];
  const claim = (a: string) => verifyAnswer(a, src).falseClaims.length > 0;
  expect(claim("TPWF's audited revenue was $13,415,331 [2021 annual report, p. 11].")).toBe(true);
  expect(claim("These are unaudited statements.")).toBe(false);
  expect(claim("The reports don't give an audited figure.")).toBe(false);
  expect(claim("It is not an audited accounting of what TPWF spent.")).toBe(false);
  expect(claim("So I can't call any of these numbers audited.")).toBe(false);
});
