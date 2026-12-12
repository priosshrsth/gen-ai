import { describe, expect, test } from "bun:test";

import { coveredYears, formatFinancials, runCalculation } from "./reports.format";
import { lexicalTerms, mergeHybrid, unitVariants } from "./reports.search-utils";
import type { FinancialsResult } from "./reports-financials.service";

describe("reports.search-utils", () => {
  test("unitVariants normalizes USD aliases and singular/plural nouns", () => {
    expect(unitVariants("dollars")).toEqual(["usd"]);
    expect(unitVariants("$")).toEqual(["usd"]);
    expect(unitVariants("acre")).toEqual(["acre", "acres"]);
    expect(unitVariants("acres")).toEqual(["acres", "acre"]);
    expect(unitVariants("")).toBeNull();
  });

  test("lexicalTerms prioritizes proper nouns and drops stop words", () => {
    const terms = lexicalTerms("What happened with Powderhorn Ranch in Texas?", undefined);
    expect(terms[0]).toBe("Powderhorn Ranch");
    expect(terms).not.toContain("Texas");
    expect(terms).not.toContain("What");
  });

  test("mergeHybrid drops distant non-lexical hits and boosts dual-matched rows", () => {
    const vec = [
      { id: "1", distance: 0.3 },
      { id: "2", distance: 0.85 },
      { id: "4", distance: 0.85 },
    ];
    const lex = [{ id: "3" }, { id: "2" }];
    const merged = mergeHybrid(vec, lex, 5, 0.6);
    expect(merged.map((r) => r.id)).toEqual(["2", "1", "3"]);

    const strict = mergeHybrid([{ id: "far", distance: 0.9 }], [], 5, 0.6);
    expect(strict).toEqual([]);
  });
});

describe("reports.format", () => {
  test("runCalculation computes exact USD and percentage values", () => {
    expect(
      runCalculation({ operation: "difference", values: [20170604, 15000000], unit: "USD" }),
    ).toContain("$5,170,604");
    expect(runCalculation({ operation: "percent_change", values: [100, 125] })).toContain("25.0%");
    expect(runCalculation({ operation: "ratio", values: [7884601, 3867243] })).toContain("2.04x");
  });

  test("formatFinancials keeps field-mapped lines even in summary mode", () => {
    const sample: FinancialsResult = {
      years: [
        {
          fiscalYear: 2025,
          cite: "[2025 annual report, p. 11]",
          unaudited: true,
          revenue: { total: 27699401, contributions: 18613828, lines: [] },
          expenses: {
            total: 20170604,
            program: 19205805,
            support: 964799,
            programShare: "95.2%",
            supportShare: "4.8%",
            lines: [
              { label: "Gear Up", group: "program", field: "game_wardens", amount: 2459523 },
              { label: "Conservation", group: "program", amount: 15206717 },
            ],
          },
          netChange: 7528797,
          netAssetsEnd: 87728930,
          otherChanges: [],
          balanceSheet: {
            totalAssets: 97845081,
            totalLiabilities: 10116151,
            cashAndInvestments: null,
          },
        },
      ],
      missingYears: [2013],
      totals: {
        years: "2025–2025 (1 years with statements)",
        revenue: 27699401,
        contributions: 18613828,
        expenses: 20170604,
        programSpending: 19205805,
        supportSpending: 964799,
        programShareOfExpenses: "95.2%",
        programShareRange: null,
        supportShareOfExpenses: "4.8%",
        spentShareOfRevenue: "72.8%",
        byPrintedCategory: {
          "Gear Up": { amount: 2459523, years: [2025] },
          Conservation: { amount: 15206717, years: [2025] },
        },
        byField: { game_wardens: { amount: 2459523, years: [2025] } },
        notByField: 15206717,
      },
      notes: ["Condensed, unaudited."],
    };
    const out = formatFinancials(sample, "summary");
    expect(out).toContain("4.8%");
    expect(out).toContain("Gear Up (game_wardens): $2,459,523");
    expect(out).toContain("MISSING YEARS");
    expect(out).toContain("total assets $97,845,081");
  });
});

describe("coveredYears", () => {
  const all = [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
  test("a line printed in one year is labelled as that year only", () => {
    expect(coveredYears([2025], all)).toBe("FY 2025 only, not all of 2013–2025");
  });
  test("runs of years are collapsed", () => {
    expect(coveredYears([2019, 2020, 2021, 2022, 2023, 2024], all)).toBe(
      "FY 2019–2024 only, not all of 2013–2025",
    );
    expect(coveredYears([2013, 2014, 2016], all)).toBe(
      "FY 2013–2014, 2016 only, not all of 2013–2025",
    );
  });
  test("a category in every year says so", () => {
    expect(coveredYears(all, all)).toBe("every year in the range");
    expect(coveredYears([2025], [2025])).toBe("FY 2025");
  });
});
