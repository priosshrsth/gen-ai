import z from "zod";

import { appConfig } from "#src/config/app.config";
import { fastModel, reportsModel } from "#src/llm/model";
import {
  EVIDENCE_CHARS,
  evidenceFor,
  evidenceRecordsFor,
  extractCites,
  indexToolOutputs,
  markFlagged,
  needsCheck,
  splitClaims,
  type Claim,
  type ClaimVerdict,
  type OutputIndex,
} from "./local-check.evidence";

export {
  evidenceFor,
  extractCites,
  indexToolOutputs,
  markFlagged,
  needsCheck,
  splitClaims,
  type Claim,
  type ClaimVerdict,
  type OutputIndex,
};

// Local claim-by-claim fact-checker. Groups claims by their primary citation and checks batches
// sequentially so a single local GPU reuses KV cache cleanly without concurrent VRAM thrashing.

const BATCH_SIZE = 3;

const BatchCheck = z.object({
  results: z.array(
    z.object({
      claimIndex: z.number().int().describe("The #index of the claim being checked"),
      details: z
        .array(
          z.object({
            detail: z
              .string()
              .describe(
                "One atomic assertion from the claim (amount, qualifier, who/program, whose money, year/period, place, purpose)",
              ),
            sourceQuote: z
              .string()
              .describe(
                "Exact short phrase copied from the source records proving this detail. MUST be empty string if not stated or contradicted.",
              ),
            inSource: z.enum(["stated", "not_stated", "contradicted"]),
            note: z
              .string()
              .describe(
                'MUST be empty string "" when inSource is "stated". Only explain briefly when not_stated or contradicted.',
              ),
          }),
        )
        .describe(
          "Every atomic detail the claim asserts, including qualifiers and section context",
        ),
    }),
  ),
});

const CHECK_PROMPT = `You are a strict, skeptical fact-checker verifying claims about the Texas Parks and Wildlife Foundation (TPWF) against source records. Judge ONLY by the provided source records—never general knowledge.

For EACH numbered claim, break it into atomic details (including its section heading or table header context) and check EVERY detail:
1. Amounts & qualifiers: exact value (clean rounding like $19.2M for 19,205,805 is OK), "at least / over / more than", "in total", "alone", and CUMULATIVE (multi-year) vs single-year. Flag any cumulative figure stated as one year!
2. Attribution & whose money: TPWF vs TPWD vs partner vs specific program (e.g. Gear Up launched in 2017—pre-2017 items are NOT Gear Up). Flag any "NOT TPWF money" or "COMBINED" figure presented as TPWF's alone!
3. Time, place, region, and purpose: flag ANY specific year, facility detail, region, equipment type, or purpose ("for night operations", "largest", "because") not explicitly supported by the source text.
4. Citations: flag if the cited page's records do not actually contain the fact claimed.

Be STRICT: to mark a detail "stated", you MUST copy a supporting phrase from the source records into \`sourceQuote\`. If you cannot find an exact supporting phrase, mark it "not_stated" or "contradicted" with \`sourceQuote: ""\`. When in doubt, flag it rather than rubber-stamping. A claim stating the reports don't cover something is "stated" only if the records confirm it. Return one entry per claimIndex.`;

const judgeModel = () => (appConfig.reportsFactCheck.localThinking ? reportsModel : fastModel);

function toVerdict(
  claim: Claim,
  details: z.infer<typeof BatchCheck>["results"][number]["details"],
): ClaimVerdict {
  const problems = details.flatMap((d) => {
    if (d.inSource === "stated" && d.sourceQuote.trim()) return [];
    const kind = d.inSource === "contradicted" ? "contradicted" : "not in the source";
    const why = d.note || (d.inSource === "stated" ? "no supporting quote in source" : "");
    return [
      {
        contradicted: d.inSource === "contradicted",
        text: `${d.detail}: ${kind}${why ? ` (${why})` : ""}`,
      },
    ];
  });
  if (!problems.length) return { ...claim, verdict: "supported" };
  const contradicted = problems.some((p) => p.contradicted);
  const stated = details.length - problems.length;
  return {
    ...claim,
    verdict: contradicted || stated === 0 ? "unsupported" : "partial",
    problem: problems.map((p) => p.text).join("; "),
  };
}

type ClaimBatch = { claims: Claim[]; records: Set<string>; chars: number };

function addToBatch(batch: ClaimBatch, claim: Claim, recs: string[]) {
  batch.claims.push(claim);
  for (const r of recs) {
    if (!batch.records.has(r)) {
      batch.records.add(r);
      batch.chars += r.length + 2;
    }
  }
}

/** Pack claims by deduplicated evidence size so no claim's cited records are ever truncated off. */
function packBatches(
  claims: Claim[],
  index: OutputIndex,
): { batches: ClaimBatch[]; noSource: ClaimVerdict[] } {
  const sorted = [...claims].sort((a, b) => (a.cites[0] ?? "").localeCompare(b.cites[0] ?? ""));
  const batches: ClaimBatch[] = [];
  const noSource: ClaimVerdict[] = [];
  let current: ClaimBatch = { claims: [], records: new Set(), chars: 0 };

  for (const claim of sorted) {
    const recs = evidenceRecordsFor(claim, index);
    if (!recs.length) {
      noSource.push({
        ...claim,
        verdict: "no_source",
        problem: "No source record matches this claim's citation or numbers.",
      });
      continue;
    }
    const added = recs.filter((r) => !current.records.has(r)).reduce((s, r) => s + r.length + 2, 0);
    if (
      current.claims.length &&
      (current.claims.length >= BATCH_SIZE || current.chars + added > EVIDENCE_CHARS)
    ) {
      batches.push(current);
      current = { claims: [], records: new Set(), chars: 0 };
    }
    addToBatch(current, claim, recs);
  }
  if (current.claims.length) batches.push(current);
  return { batches, noSource };
}

async function checkBatch(
  batch: ClaimBatch,
  notes: string[],
  signal?: AbortSignal,
): Promise<ClaimVerdict[]> {
  const notesBlock = notes.length
    ? `\n\nNotes that come with the data:\n- ${[...new Set(notes)].join("\n- ")}`
    : "";
  const evidence = [...batch.records].join("\n\n") + notesBlock;
  const claimList = batch.claims
    .map((claim, idx) => `#${idx}${claim.context ? ` (${claim.context})` : ""}:\n${claim.text}`)
    .join("\n\n");
  const judge = judgeModel().withStructuredOutput(BatchCheck);
  const { results } = await judge.invoke(
    [
      { role: "system", content: CHECK_PROMPT },
      { role: "user", content: `Source records:\n${evidence}\n\nClaims to check:\n${claimList}` },
    ],
    { signal },
  );
  const byIdx = new Map(results.map((r) => [r.claimIndex, r.details]));
  return batch.claims.map((claim, idx) => {
    const details = byIdx.get(idx);
    return details ? toVerdict(claim, details) : { ...claim, verdict: "supported" };
  });
}

export const claimKey = (c: Claim) => `${c.context ?? ""}::${c.text}`;

/** Checks every claim that cites something or states a number, packed into size-bounded batches. */
export async function localCheck(
  answer: string,
  toolOutputs: string[],
  signal?: AbortSignal,
  skipSupported?: Set<string>,
): Promise<{ checked: number; flagged: ClaimVerdict[] }> {
  const index = indexToolOutputs(toolOutputs);
  const claims = splitClaims(answer).filter(needsCheck);
  const toRun = skipSupported ? claims.filter((c) => !skipSupported.has(claimKey(c))) : claims;
  const { batches, noSource } = packBatches(toRun, index);
  const verdicts: ClaimVerdict[] = [...noSource];
  for (const batch of batches) {
    verdicts.push(...(await checkBatch(batch, index.notes, signal)));
  }
  const order = new Map(claims.map((c, i) => [c, i]));
  return {
    checked: claims.length,
    flagged: verdicts
      .filter((r) => r.verdict !== "supported")
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
  };
}
