import { describe, expect, test } from "bun:test";

import {
  evidenceFor,
  extractCites,
  indexToolOutputs,
  markFlagged,
  needsCheck,
  splitClaims,
} from "./local-check.service";

const answer = `### Game wardens

Gear Up has delivered more than $8 million of equipment [2025 annual report, p. 10]. TPWF raised about $20 million for the Training Center. [2020 annual report, p. 6]
- The reports don't give one overall total.

| Year | Revenue |
|------|---------|
| 2018 | $15,560,599 [2018 annual report, p. 17] |`;

const outputs = [
  JSON.stringify([
    {
      cite: "[2025 annual report, p. 10]",
      value: 8000000,
      quote: "More than $8 million worth of equipment…",
    },
    { cite: "[2020 annual report, p. 6]", value: 20000000, quote: "TPWF raised $20 million…" },
  ]),
  JSON.stringify({
    years: [
      { fiscalYear: 2018, cite: "[2018 annual report, p. 17]", revenue: { total: 15560599 } },
    ],
    totals: { revenue: 15560599 },
    notes: ["These are the condensed, UNAUDITED statements."],
  }),
];

describe("splitClaims", () => {
  test("splits sentences, bullets and table rows, skipping headings and separators", () => {
    const claims = splitClaims(answer);
    expect(claims.map((c) => c.text)).toEqual([
      "Gear Up has delivered more than $8 million of equipment [2025 annual report, p. 10].",
      "TPWF raised about $20 million for the Training Center. [2020 annual report, p. 6]",
      "- The reports don't give one overall total.",
      "| 2018 | $15,560,599 [2018 annual report, p. 17] |",
    ]);
    expect(claims.at(-1)?.context).toBe(
      "section: Game wardens | table columns: | Year | Revenue |",
    );
    expect(claims[1]?.cites).toEqual(["[2020 annual report, p. 6]"]);
  });

  test("extracts semicolon multi-citations and preserves bold sub-heading context", () => {
    const md =
      "**2. Gear Up for Game Wardens**\n- Thermal drones and airboats [2019 annual report, p. 7; 2023 annual report, p. 7].";
    const claims = splitClaims(md);
    expect(claims).toHaveLength(1);
    expect(claims[0]?.context).toBe("section: 2. Gear Up for Game Wardens");
    expect(claims[0]?.cites).toEqual(["[2019 annual report, p. 7]", "[2023 annual report, p. 7]"]);
    expect(claims.filter(needsCheck)).toHaveLength(1);
    expect(extractCites("See [2016 annual report, p. 11; 2017 annual report, p. 7].")).toEqual([
      "[2016 annual report, p. 11]",
      "[2017 annual report, p. 7]",
    ]);
  });

  test("does not split sentences on single-letter initials like S. Reed Morian", () => {
    const claims = splitClaims(
      "- Renamed for TPWF trustee S. Reed Morian [2024 annual report, p. 7].",
    );
    expect(claims).toHaveLength(1);
    expect(claims[0]?.text).toContain("S. Reed Morian");
  });

  test("only sentences with a citation or a number get checked", () => {
    const checked = splitClaims(answer)
      .filter(needsCheck)
      .map((c) => c.text);
    expect(checked).toHaveLength(3);
    expect(checked.some((t) => t.includes("overall total"))).toBe(false);
  });
});

describe("evidenceFor", () => {
  const index = indexToolOutputs(outputs);

  test("gives the cited records and the data's notes", () => {
    const [first] = splitClaims(answer);
    const evidence = first ? evidenceFor(first, index) : "";
    expect(evidence).toContain("More than $8 million");
    expect(evidence).not.toContain("Training Center");
    expect(evidence).toContain("UNAUDITED");
  });

  test("finds records by number when a claim has no citation", () => {
    const evidence = evidenceFor({ text: "Revenue was $15,560,599.", cites: [] }, index);
    expect(evidence).toContain("15560599");
  });

  test("finds records by rounded scaled numbers ($8 million -> 8000000)", () => {
    const evidence = evidenceFor({ text: "Over $8 million in gear.", cites: [] }, index);
    expect(evidence).toContain("8000000");
  });

  test("indexes compact formatted text outputs and nested similarFigures", () => {
    const formatted = [
      `FIGURES MENTIONED IN REPORTS (1 results):\n- [2024 annual report, p. 7] $6,300,000 (CUMULATIVE: multi-year 2017–2024)\n  Gear Up equipment.\n  Quote: "Over $6.3 million."`,
      JSON.stringify([
        {
          cite: "[2025 annual report, p. 10]",
          value: 8000000,
          similarFiguresInOtherReports: [
            { cite: "[2023 annual report, p. 7]", value: 4600000, quote: "Over $4.6 million." },
          ],
        },
      ]),
    ];
    const idx = indexToolOutputs(formatted);
    expect(
      evidenceFor(
        { text: "Gear Up [2024 annual report, p. 7]", cites: ["[2024 annual report, p. 7]"] },
        idx,
      ),
    ).toContain("CUMULATIVE");
    expect(
      evidenceFor(
        { text: "Gear Up [2023 annual report, p. 7]", cites: ["[2023 annual report, p. 7]"] },
        idx,
      ),
    ).toContain("4600000");
  });
});

test("every claim is an exact substring of the answer, so it can be marked", () => {
  for (const c of splitClaims(answer)) expect(answer.includes(c.text)).toBe(true);
});

test("markFlagged puts ⚠️ after each flagged claim", () => {
  const text = "A is true. B is not.";
  expect(markFlagged(text, [{ text: "B is not.", cites: [], verdict: "unsupported" }])).toBe(
    "A is true. B is not. ⚠️",
  );
});
