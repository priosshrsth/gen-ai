import z from "zod";

import { appConfig } from "#src/config/app.config";
import { runClaudeJson } from "#src/lib/claude-cli";

// Claim-by-claim fact-check of a report answer by Claude, against the tool results the answer was
// built from. Catches what the number check (verify-answer.ts) can't: real numbers attached to the
// wrong claim, e.g. "$8 million into game wardens in total" when $8M is one program's figure, a
// park put in the wrong region, others' money presented as TPWF's, or a dropped caveat.
// Claude returns the answer corrected; the number check then runs on that version too.

export const FactCheck = z.object({
  issues: z.array(
    z.object({
      claim: z.string().describe("The exact words from the answer that are wrong or misleading"),
      problem: z.string().describe("What's wrong, in one sentence, based on the tool results"),
    }),
  ),
  corrected: z
    .string()
    .describe("The full answer with every issue fixed; the answer unchanged if there are none"),
});
export type FactCheck = z.infer<typeof FactCheck>;

export type FactCheckInput = {
  question: string;
  answer: string;
  toolOutputs: string[];
  numberProblems: string[]; // from verify-answer.ts, for Claude to fix as well
  signal?: AbortSignal;
};

export function factCheckPrompt(input: FactCheckInput): string {
  const flagged = input.numberProblems.length
    ? `\nAn automatic check already found these, which must be fixed too:\n${input.numberProblems.map((p) => `- ${p}`).join("\n")}\n`
    : "";
  return `You are the fact-checker for an assistant that answers questions about the Texas Parks and Wildlife Foundation's (TPWF) annual reports. Accuracy is everything: people make decisions with these answers. The assistant was given only the tool results below. Check its answer against them, claim by claim.

An issue is any claim that:
- isn't stated in the tool results, or goes beyond them (a total, trend, ranking or cause they don't give);
- uses a real number for the wrong thing: wrong scope ("in total" when it's one program, one year or one project), wrong year, wrong place;
- puts a place in the wrong region (judge by the tool results' tags and the quotes; if unsure, don't name a region);
- presents money as TPWF's when its whoseMoney says it isn't, or isn't stated;
- adds up "amounts the reports mention" as if they were a complete total, without saying so;
- ignores that other reports give a different figure for the same fact (similarFiguresInOtherReports with a quote about the same thing): the answer must say the reports differ and give both;
- drops a caveat the results carry: unaudited statements, a restated year, a missing year, "about / more than", a multi-year (cumulative) total, spending not broken down by region or field;
- calls the statements audited (they are all unaudited);
- cites anything other than a \`cite\` string from the results, exactly as written, e.g. [2018 annual report, p. 17], or uses square brackets for anything but a citation (use parentheses instead).
${flagged}
Then write \`corrected\`: the answer with each issue fixed by rewording, adding the missing caveat, or removing the claim. Keep everything that is right, and keep the structure and tone. Every number must be copied from the tool results (or rounded the same way, e.g. $19.2 million for 19,205,805). Never add facts that aren't in the tool results. If the answer has no issues, return it unchanged with an empty issues list.

Question:
${input.question}

Tool results:
${input.toolOutputs.join("\n\n")}

Answer to check:
${input.answer}`;
}

export async function factCheckAnswer(input: FactCheckInput): Promise<FactCheck> {
  return runClaudeJson({
    prompt: factCheckPrompt(input),
    schema: FactCheck,
    model: appConfig.reportsFactCheck.model,
    timeoutMs: appConfig.reportsFactCheck.timeoutMs,
    signal: input.signal,
  });
}
