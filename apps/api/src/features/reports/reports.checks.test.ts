import { describe, expect, test } from "bun:test";

import { chunkText } from "./chunk-text";
import { checkColumn, compareYears } from "./reports.checks";
import type { ReportExtraction, StatementLine } from "./reports.extraction";
import { programAreaForLine } from "./reports.taxonomy";

const line = (
  kind: StatementLine["kind"],
  amount: number,
  label: string = kind,
): StatementLine => ({
  kind,
  label,
  amount,
  program: null,
});

// The 2025 report's statement of activities, as printed.
const fy2025 = {
  fiscalYear: 2025,
  lines: [
    line("contribution_item", 3_867_243),
    line("contribution_item", 7_884_601),
    line("contribution_item", 3_892_310),
    line("contribution_item", 2_719_674),
    line("contribution_item", 250_000),
    line("contributions_total", 18_613_828),
    line("revenue_item", 8_654_812),
    line("revenue_item", 430_761),
    line("revenue_total", 27_699_401),
    line("program_item", 15_206_717),
    line("program_item", 740_772),
    line("program_item", 2_459_523),
    line("program_item", 798_793),
    line("program_total", 19_205_805),
    line("support_item", 89_006),
    line("support_item", 875_793),
    line("support_total", 964_799),
    line("expense_total", 20_170_604),
    line("net_assets_beginning", 80_200_133),
    line("net_change", 7_528_797),
    line("net_assets_end", 87_728_930),
  ],
};

describe("checkColumn", () => {
  test("a statement that adds up passes", () => {
    expect(checkColumn(fy2025)).toEqual([]);
  });

  test("a misread line is caught by its group total", () => {
    const misread = {
      ...fy2025,
      lines: fy2025.lines.map((l) => (l.amount === 740_772 ? { ...l, amount: 470_772 } : l)),
    };
    const problems = checkColumn(misread);
    expect(problems.some((p) => p.startsWith("program spending"))).toBe(true);
  });

  test("negative investment income (a loss) is added, not subtracted", () => {
    const col = {
      fiscalYear: 2022,
      lines: [
        line("contributions_total", 13_197_528),
        line("revenue_item", -5_926_112),
        line("revenue_item", 302_436),
        line("revenue_total", 7_573_852),
        line("expense_total", 8_696_364),
      ],
    };
    expect(checkColumn(col)).toEqual([]);
  });

  test("a balance-sheet-only column is fine; a statement missing its totals is not", () => {
    expect(checkColumn({ fiscalYear: 2024, lines: [line("net_assets_end", 80_200_133)] })).toEqual(
      [],
    );
    expect(checkColumn({ fiscalYear: 2024, lines: [line("program_item", 5)] })).toEqual([
      "no revenue_total line",
      "no expense_total line",
    ]);
  });
});

describe("compareYears", () => {
  test("notes a year that two reports print differently", () => {
    const report = (reportYear: number, revenue: number): ReportExtraction => ({
      reportYear,
      statement: {
        title: "",
        page: 1,
        unaudited: true,
        columns: [{ fiscalYear: 2017, lines: [line("revenue_total", revenue)] }],
      },
      figures: [],
      pages: [],
    });
    expect(compareYears([report(2017, 100), report(2018, 100)])).toEqual([]);
    expect(compareYears([report(2017, 100), report(2018, 5_000)])).toHaveLength(1);
  });
});

describe("chunkText", () => {
  const sentence = (i: number) => `Sentence number ${i} is about conserving Texas habitat. `;

  test("short pages stay whole", () => {
    expect(chunkText("One page.")).toEqual(["One page."]);
  });

  test("long pages split on sentences, and no sentence is lost", () => {
    const text = Array.from({ length: 80 }, (_, i) => sentence(i)).join("");
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1400 + 200);
    for (let i = 0; i < 80; i++) expect(chunks.some((c) => c.includes(`number ${i} `))).toBe(true);
  });

  test("a short last sentence joins the previous passage instead of being dropped", () => {
    const text = Array.from({ length: 25 }, (_, i) => sentence(i)).join("") + "The end.";
    const chunks = chunkText(text);
    expect(chunks.at(-1)?.endsWith("The end.")).toBe(true);
  });
});

describe("programAreaForLine", () => {
  test("pre-2019 spending types have no field; unknown labels are undefined", () => {
    expect(programAreaForLine("Grants")).toBeNull();
    expect(programAreaForLine("Direct Project Cost  and Scholarships")).toBeNull();
    expect(programAreaForLine("Something new")).toBeUndefined();
  });
});
