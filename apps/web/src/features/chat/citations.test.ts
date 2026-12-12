import { expect, test } from "bun:test";

import { linkCitations } from "./citations";

const API = "https://api.example.test";

test("links a citation to its PDF page", () => {
  expect(linkCitations("Revenue was $27,699,401 [2025 annual report, p. 11].", API)).toBe(
    "Revenue was $27,699,401 \\[[2025 annual report, p. 11](https://api.example.test/reports/pdf/2025#page=11)\\].",
  );
});

test("links each citation in a combined bracket", () => {
  const out = linkCitations("[2024 annual report, p. 10; 2025 annual report, p. 2]", API);
  expect(out).toContain("(https://api.example.test/reports/pdf/2024#page=10)");
  expect(out).toContain("(https://api.example.test/reports/pdf/2025#page=2)");
});

test("leaves other brackets and existing links alone", () => {
  const text = "See [the docs](https://x.test) and [note 3].";
  expect(linkCitations(text, API)).toBe(text);
});
