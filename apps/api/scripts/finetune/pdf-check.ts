import { splitClaims } from "#src/features/reports/local-check.evidence";
import { answerNumbers } from "#src/features/reports/numbers";

import { pagesPrinting, pdfPages } from "#scripts/reports/pdf-text";

// The last check on a training answer: every exact figure it cites must be printed on that page
// of the original PDF. The database checks (verify-answer, cite-check) compare the answer with
// the tool results; this compares it with the source documents, so a mistake in the database
// can't become something the model is trained to repeat.
//
// Checked: exact amounts ("$15,206,717", "75,000 trees"), the ones a reader would look up.
// Not checked: rounded figures ("$19.2 million"), percentages, and numbers the tools compute
// rather than print (totals over years, averages, surpluses, program/support sums).

// Tool-output lines whose numbers are computed, not printed in a report.
const COMPUTED_LINE =
  /^\s*(?:Totals:|Average per year|Years when expenses exceeded|Revenue minus expenses|Net change|YoY|Program spending by|Program share|Expenses:|RESULT|Result|=)/i;

const exact = (text: string) => /\d,\d{3}/.test(text) && !/%|percent|million|billion/i.test(text);

function computedNumbers(outputs: string[], calculations: string[]): Set<number> {
  const out = new Set<number>();
  for (const line of outputs.join("\n").split("\n"))
    if (COMPUTED_LINE.test(line)) for (const n of answerNumbers(line)) out.add(Math.round(n.value));
  // The calculate tool's results are all computed.
  for (const n of answerNumbers(calculations.join("\n"))) out.add(Math.round(n.value));
  return out;
}

const CITE = /(\d{4}) annual report, p\. (\d+)/;

/** "170 million" or "170M" for 170,000,000; null when the amount isn't a round number of millions. */
function inWords(value: number): RegExp | null {
  for (const [scale, word] of [
    [1e9, "(?:billion|bn|B\\b)"],
    [1e6, "(?:million|M\\b)"],
  ] as const) {
    const v = value / scale;
    if (v >= 1 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-9)
      return new RegExp(`(?<![\\d.])${String(v).replace(".", "\\.")}\\s*\\+?\\s*${word}`, "i");
  }
  return null;
}

/** Problems: "$1,234,567 is not printed on [2020 annual report, p. 11]". Empty when all is well. */
export async function pdfProblems(
  answer: string,
  outputs: string[],
  calculations: string[] = [],
): Promise<string[]> {
  const computed = computedNumbers(outputs, calculations);
  const problems: string[] = [];
  for (const claim of splitClaims(answer)) {
    if (!claim.cites.length) continue;
    for (const n of answerNumbers(claim.text)) {
      if (!exact(n.text) || computed.has(Math.round(n.value))) continue;
      let found = false;
      // Round amounts are often printed in words: "$170 million", "$1.2 billion".
      const words = inWords(n.value);
      for (const cite of claim.cites) {
        const m = CITE.exec(cite);
        if (!m) continue;
        const pages = await pdfPages(Number(m[1])).catch(() => []);
        const page = Number(m[2]);
        if (pagesPrinting(pages, n.value).includes(page)) found = true;
        if (words && words.test(pages[page - 1] ?? "")) found = true;
      }
      if (!found) problems.push(`${n.text} is not printed on ${claim.cites.join(" ")} in the PDF`);
    }
  }
  return problems;
}
