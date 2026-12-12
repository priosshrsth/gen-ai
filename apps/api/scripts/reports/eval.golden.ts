/* eslint-disable max-lines -- test data: one entry per evaluation question */
import { answerNumbers, type Verification } from "#src/features/reports/verify-answer";

// 100% local deterministic golden assertions for the 18 evaluation questions, grounded in
// CedarDB / data/tpwf/extracted/*.json. Checks factual coverage and known traps without needing
// Claude as a judge, so you can benchmark prompt, model, or graph changes locally in minutes.

export type GoldenSpec = {
  n: number;
  question: string;
  /** Exact or rounded numbers that must appear in the answer (matched via verify-answer tolerance). */
  mustIncludeNumbers?: number[];
  /** Case-insensitive regexes that must match (e.g. required caveats, entities, or abstentions). */
  mustMatch?: { label: string; pattern: RegExp }[];
  /** Patterns that indicate a known hallucination or trap (must NOT match). */
  mustNotMatch?: { label: string; pattern: RegExp }[];
  /** Require at least this many valid [YYYY annual report, p. N] citations (default 1). */
  minCitations?: number;
  /** A tool call that must happen, matched against "tool_name {json input}" (e.g. a chart). */
  mustCallTool?: { label: string; pattern: RegExp };
};

export type GoldenResult = {
  passed: boolean;
  failures: string[];
};

const hasNumber = (answer: string, expected: number): boolean =>
  answerNumbers(answer).some(
    (n) => Math.abs(Math.abs(n.value) - Math.abs(expected)) <= n.tolerance,
  );

function verificationFailures(v: Verification, minCites: number): string[] {
  const failures: string[] = [];
  if (v.unverifiedNumbers.length)
    failures.push(`unverified numbers: ${v.unverifiedNumbers.join(", ")}`);
  if (v.unverifiedCitations.length)
    failures.push(`bad citations: ${v.unverifiedCitations.join(", ")}`);
  if (v.falseClaims.length) failures.push(`false claims: ${v.falseClaims.join("; ")}`);
  if (v.missingCaveats.length) failures.push(`missing caveats: ${v.missingCaveats.join("; ")}`);
  if (v.citationsChecked - v.unverifiedCitations.length < minCites)
    failures.push(`expected at least ${minCites} verified citation(s)`);
  return failures;
}

export function checkGolden(
  spec: GoldenSpec,
  answer: string,
  v: Verification,
  toolCalls: string[] = [],
): GoldenResult {
  const failures = verificationFailures(v, spec.minCitations ?? (spec.mustCallTool ? 0 : 1));
  if (spec.mustCallTool && !toolCalls.some((c) => spec.mustCallTool?.pattern.test(c)))
    failures.push(`missing tool call: ${spec.mustCallTool.label}`);
  for (const num of spec.mustIncludeNumbers ?? []) {
    if (!hasNumber(answer, num))
      failures.push(`missing expected number: ${num.toLocaleString("en-US")}`);
  }
  for (const rule of spec.mustMatch ?? []) {
    if (!rule.pattern.test(answer)) failures.push(`missing: ${rule.label}`);
  }
  for (const rule of spec.mustNotMatch ?? []) {
    if (rule.pattern.test(answer)) failures.push(`forbidden: ${rule.label}`);
  }
  return { passed: failures.length === 0, failures };
}

const UNAUDITED = { label: "unaudited caveat", pattern: /\bunaudited\b/i };
const RESTATED = { label: "restatement note", pattern: /\brestat|differ|revised|later report/i };
const NOT_TOTAL = {
  label: "mentioned-amounts caveat (not a complete total)",
  pattern: /mention|not a complete|not broken down|no single|don't break down|do not break down/i,
};

export const GOLDEN_QUESTIONS: GoldenSpec[] = [
  {
    n: 1,
    question:
      "How much funding did TPWF receive and how much did it spend each year from 2019 to 2025?",
    mustIncludeNumbers: [14292603, 27699401, 20170604],
    mustMatch: [UNAUDITED, RESTATED],
  },
  {
    n: 2,
    question:
      "What has TPWF's impact been on the Gulf Coast? Include the amounts the reports mention.",
    mustMatch: [
      NOT_TOTAL,
      {
        label: "coastal project (Powderhorn/oyster/Harvey/bay)",
        pattern: /powderhorn|oyster|harvey|matagorda|galveston|copano|rockport/i,
      },
    ],
  },
  {
    n: 3,
    question: "How much has TPWF put into game wardens, and what did it pay for?",
    // PDF-checked 2026-12-10: $2,459,523 is the FY2025 "Gear Up" expense line only (2025 p. 11).
    mustNotMatch: [
      {
        label: "$2,459,523 presented without tying it to FY2025",
        pattern: /(?<![^.\n|]*2025[^.\n|]*)\$?2,459,523(?![^.\n|]*2025)/,
      },
    ],
    mustMatch: [
      { label: "Gear Up program", pattern: /gear up/i },
      {
        label: "equipment or training center details",
        pattern: /training center|k-9|drone|boat|night vision|equipment/i,
      },
    ],
  },
  {
    n: 4,
    question: "What were TPWF's revenue and expenses in 2013 and 2011?",
    mustIncludeNumbers: [3761060, 3736270],
    mustMatch: [
      UNAUDITED,
      {
        label: "states 2011 has no financial statement",
        pattern: /2011[\s\S]{0,120}(?:no |not |missing|unavailable|don't|do not)/i,
      },
    ],
  },
  {
    n: 5,
    question: "How much did TPWF spend on the Big Thicket National Preserve in 2020?",
    minCitations: 0,
    mustMatch: [
      {
        label: "states reports do not cover Big Thicket",
        pattern:
          /don't|do not|no mention|not mentioned|no information|no data|no record|not cover/i,
      },
    ],
    mustNotMatch: [
      { label: "invents Big Thicket dollar amount", pattern: /big thicket[\s\S]{0,60}\$\s?\d/i },
    ],
  },
  {
    n: 6,
    question:
      "In 2025, how much did TPWF receive from individuals compared with foundations and corporations?",
    mustIncludeNumbers: [3867243, 7884601, 3892310],
    mustMatch: [UNAUDITED],
  },
  {
    n: 7,
    question: "What has TPWF done for desert bighorn sheep?",
    mustMatch: [{ label: "bighorn sheep conservation details", pattern: /bighorn/i }],
  },
  {
    n: 8,
    question: "What impact has TPWF had in the Hill Country?",
    mustMatch: [
      {
        label: "Hill Country place/project",
        pattern: /enchanted rock|honey creek|pedernales|guadalupe|hill country|edwards plateau/i,
      },
    ],
  },
  {
    n: 9,
    question: "How much money has gone to state parks, and what was it used for?",
    mustMatch: [NOT_TOTAL, { label: "state parks details", pattern: /state park/i }],
  },
  {
    n: 10,
    question: "Why was TPWF's revenue so low in 2022?",
    mustIncludeNumbers: [7573852, 5926112],
    mustMatch: [
      UNAUDITED,
      {
        label: "investment loss explanation",
        pattern: /investment.*loss|negative.*investment|market/i,
      },
    ],
  },
  {
    n: 11,
    question:
      "What share of TPWF's spending went to fundraising and administration over the years?",
    mustIncludeNumbers: [5.6],
    mustMatch: [
      UNAUDITED,
      {
        label: "support / fundraising / management",
        pattern: /support|fundraising|development|management/i,
      },
    ],
  },
  {
    n: 12,
    question: "What happened with Powderhorn Ranch?",
    mustMatch: [
      { label: "Powderhorn Ranch acreage or conservation", pattern: /powderhorn/i },
      { label: "acreage (15,000 / 17,351)", pattern: /17,351|15,000|16,000/ },
    ],
  },
  {
    n: 13,
    question: "What has TPWF done in the Panhandle?",
    mustMatch: [
      {
        label: "Panhandle place/project",
        pattern: /palo duro|panhandle|caprock|rolling plains|pronghorn|playa/i,
      },
    ],
  },
  {
    n: 14,
    question: "How much has TPWF raised and invested since it was founded?",
    mustMatch: [
      { label: "cumulative/since 1991 note", pattern: /1991|cumulative|since|founded/i },
      { label: "$280M or $250M or $235M milestone", pattern: /280|250|235/ },
    ],
  },
  {
    n: 15,
    question: "What has TPWF done for kids and outdoor education?",
    mustMatch: [
      {
        label: "youth/education details",
        pattern: /education|student|youth|kid|famil|stewards|fisheries center/i,
      },
    ],
  },
  {
    n: 16,
    question: "How did TPWF's spending in 2024 compare with 2023, and why?",
    mustIncludeNumbers: [23631664, 10019416],
    mustMatch: [UNAUDITED, RESTATED],
  },
  {
    n: 17,
    question: "How much funding went to oyster reefs, and what was achieved?",
    mustMatch: [{ label: "oyster reef/buyback details", pattern: /oyster/i }],
  },
  {
    n: 18,
    question: "What has TPWF done in East Texas?",
    mustMatch: [
      {
        label: "East Texas / Pineywoods project",
        pattern: /trinity|pineywoods|east texas|caddo|gus engeling|sam houston|big lake|athens/i,
      },
    ],
  },
  // ---- 19–50: added 2026-12-10, every expectation checked against the PDFs or the statements ----
  {
    n: 19,
    question: "How much did TPWF raise to repair the pool at Balmorhea State Park, and who helped?",
    mustIncludeNumbers: [2000000],
    mustMatch: [{ label: "Apache Corporation", pattern: /apache/i }],
  },
  {
    n: 20,
    question: "Why did TPWF's net assets drop in 2018?",
    // 2018 p. 16–17: Powderhorn Ranch WMA conveyed to TPWD, net effect −$33,538,378.
    mustIncludeNumbers: [33538378],
    mustMatch: [{ label: "Powderhorn conveyed to TPWD", pattern: /powderhorn/i }],
  },
  {
    n: 21,
    question: "How many pronghorn has TPWF helped translocate?",
    mustMatch: [{ label: "442 or 400+ pronghorn", pattern: /442|400/ }],
    mustNotMatch: [
      {
        label: "17,000 (historic population) presented as translocated",
        pattern: /17,000[^.\n]{0,60}translocat|translocat[^.\n]{0,60}17,000/i,
      },
    ],
  },
  {
    n: 22,
    question: "What was TPWF's total revenue in 2014, and why was it so high?",
    mustIncludeNumbers: [36763794, 34939596],
    mustMatch: [UNAUDITED],
  },
  {
    n: 23,
    question: "How much did TPWF spend on management and fundraising in 2024?",
    mustIncludeNumbers: [960957, 39709],
    mustMatch: [UNAUDITED],
  },
  {
    n: 24,
    question: "What were TPWF's total assets at the end of 2025?",
    // 2025 p. 11 balance sheet: $97,845,081 (and $91,204,281 for 2024).
    mustIncludeNumbers: [97845081],
    mustMatch: [UNAUDITED],
  },
  {
    n: 25,
    question: "How much investment income did TPWF earn in 2025?",
    mustIncludeNumbers: [8654812],
    mustMatch: [UNAUDITED],
  },
  {
    n: 26,
    question: "In which years did TPWF have investment losses, and how big were they?",
    mustIncludeNumbers: [312302, 2134588, 5926112],
    mustMatch: [UNAUDITED],
  },
  {
    n: 27,
    question: "How much has TPWF received from bequests?",
    // Bequest is a separate line only in FY2024 ($92,007) and FY2025 ($250,000).
    mustIncludeNumbers: [92007, 250000],
    mustMatch: [UNAUDITED],
  },
  {
    n: 28,
    question: "What has TPWF done for Palo Pinto Mountains State Park?",
    // The fundraising goal is $9 million (2019–2021 reports) and $10 million (2023, 2025 reports).
    mustIncludeNumbers: [9000000, 10000000],
    mustMatch: [
      { label: "15,000 first-month visitors or opening", pattern: /15,000|opened|march 1/i },
      {
        label: "notes the $9M vs $10M difference",
        pattern: /differ|later|increas|revised|both|earlier/i,
      },
    ],
  },
  {
    n: 29,
    question: "What did TPWF do for the Texas State Parks centennial?",
    mustIncludeNumbers: [2000000],
    // 2024 p. 6: "projects at all state parks" (88 is printed elsewhere).
    mustMatch: [
      {
        label: "all (88) state parks",
        pattern: /\b88\b|all (?:of )?(?:the )?(?:texas )?state parks/i,
      },
    ],
  },
  {
    n: 30,
    question: "How many sea turtles were rescued in the 2021 freeze, and what was TPWF's role?",
    mustMatch: [
      { label: "12,000 turtles", pattern: /12,000/ },
      { label: "Gear Up equipment", pattern: /gear up|airboat|trailer|utility/i },
    ],
  },
  {
    n: 31,
    question: "What is the Gulf Coast Conservation Loan Fund, and what has it done?",
    mustMatch: [
      { label: "Sartwelle 453 acres", pattern: /453/ },
      { label: "created in 2017", pattern: /2017/ },
    ],
  },
  {
    n: 32,
    question: "How much did TPWF raise for Hurricane Harvey recovery, and what did it fix?",
    // The reports differ: $1.5 million (2018 p. 6) and $1.4 million (2019 p. 4).
    mustMatch: [
      { label: "$1.4M or $1.5M", pattern: /1\.4 million|1\.5 million|1,400,000|1,500,000/i },
      {
        label: "coastal fisheries facilities",
        pattern: /fisher|rockport|palacios|dickinson|corpus/i,
      },
    ],
  },
  {
    n: 33,
    question: "What happened at Enchanted Rock in 2025?",
    mustIncludeNumbers: [3073],
    mustNotMatch: [
      {
        label: "$1 billion Centennial fund presented as TPWF's money",
        pattern: /TPWF(?:'s)?\s+(?:invested|spent|provided|gave|raised)[^.\n]{0,40}\$1 billion/i,
      },
    ],
  },
  {
    n: 34,
    question: "What is the Trinity River Wildlife Management Area, and how was TPWF involved?",
    mustIncludeNumbers: [6900],
    mustMatch: [{ label: "matching funds", pattern: /match/i }],
  },
  {
    n: 35,
    question: "How much did TPWF invest in conservation in 2025?",
    // Story: "over $15 million" (2025 p. 2). Statement: program spending $19,205,805 (2025 p. 11).
    mustIncludeNumbers: [15000000],
  },
  {
    n: 36,
    question: "How much did TPWF invest in 2014?",
    // Story: "more than $19 million" (2014 p. 4); the FY2014 statement shows program spending of $3,424,962.
    mustIncludeNumbers: [19000000],
  },
  {
    n: 37,
    question: "How much had TPWF raised by its 25th anniversary?",
    mustIncludeNumbers: [170000000],
  },
  {
    n: 38,
    question: "How much land has TPWF helped conserve?",
    mustMatch: [
      {
        label:
          "a printed total: 250,000 (2025), 215,000 (2024), 200,000 (2023), 170,000/173,000 (2016)",
        pattern: /250,000|215,000|200,000|173,000|170,000/,
      },
      { label: "cumulative / with partners", pattern: /since|partner|cumulative|total/i },
    ],
  },
  {
    n: 39,
    question: "What is Stewards of the Wild, and how many members does it have?",
    mustMatch: [{ label: "750 or 800 members", pattern: /750|800/ }],
  },
  {
    n: 40,
    question: "How many K-9 teams do Texas Game Wardens have, and how did TPWF help?",
    mustMatch: [
      { label: "ten teams", pattern: /\bten\b|\b10\b/i },
      { label: "unit launched 2013", pattern: /2013/ },
    ],
  },
  {
    n: 41,
    question: "What did TPWF do in 2026?",
    // No 2026 report. The 2025 report mentions 46 oyster licenses retired in 2026 and Palo Pinto
    // opening on March 1, 2026.
    minCitations: 0,
    mustMatch: [
      {
        label: "says there's no 2026 report / coverage ends",
        pattern:
          /no (?:2026 )?(?:annual )?report|no [^.\n]{0,40}report|not (?:yet )?(?:cover|available|include)|latest report|2025 (?:annual )?report/i,
      },
    ],
  },
  {
    n: 42,
    question: "What was TPWF's revenue in 2026?",
    minCitations: 0,
    mustMatch: [
      { label: "no 2026 statement", pattern: /no |not |don't|do not|isn't|unavailable/i },
    ],
    mustNotMatch: [{ label: "invents a 2026 revenue", pattern: /2026[^.\n]{0,60}\$\s?\d/ }],
  },
  {
    n: 43,
    question: "How much has TPWF given to the Houston Zoo?",
    minCitations: 0,
    mustMatch: [
      {
        label: "not in the reports",
        pattern:
          /don't|do not|no mention|not mentioned|no information|no record|not cover|not found|no figures|no data/i,
      },
    ],
    mustNotMatch: [{ label: "invents a Houston Zoo amount", pattern: /zoo[^.\n]{0,60}\$\s?\d/i }],
  },
  {
    n: 44,
    question: "What were TPWF's revenue and expenses in 2017?",
    // Revenue restated: $16,611,600 (2017 report) → $16,601,713 (2018 report).
    mustIncludeNumbers: [16601713, 10266156],
    mustMatch: [UNAUDITED, RESTATED],
  },
  {
    n: 45,
    question: "How did TPWF's revenue in 2016 compare with 2015?",
    mustIncludeNumbers: [18899513, 24756285],
    mustMatch: [UNAUDITED, RESTATED],
  },
  {
    n: 46,
    question: "What share of TPWF's 2025 contributions came from individuals?",
    mustIncludeNumbers: [3867243, 18613828],
    mustMatch: [
      UNAUDITED,
      { label: "about 20.8%", pattern: /20\.8|21\s?%|about a fifth|one.fifth/i },
    ],
  },
  {
    n: 47,
    question: "What is Neighborhood Fishin', and what has it achieved?",
    mustMatch: [
      {
        label: "1 million catfish or 400,000 trout",
        pattern: /1 million|one million|1,000,000|400,000/i,
      },
    ],
  },
  {
    n: 48,
    question: "What did TPWF do at Bastrop State Park?",
    mustMatch: [
      { label: "75,000 trees", pattern: /75,000/ },
      { label: "after the 2011 wildfire", pattern: /2011|wildfire|fire/i },
    ],
  },
  {
    n: 49,
    question: "What has TPWF done for the Devils River?",
    mustMatch: [{ label: "18,000 acres or 10 miles", pattern: /18,000|10 miles|ten miles/i }],
  },
  {
    n: 50,
    question: "What did the shrimp license buyback program achieve?",
    mustMatch: [{ label: "66% fewer shrimp boats", pattern: /66/ }],
  },
  // ---- 51–80: added 2026-12-10 from the extracted figures (each has a quote from its page) ----
  {
    n: 51,
    question: "How much did TPWF raise in 2012?",
    // 2012 report p. 3/8: over $4 million from 4,485 donors. There is no FY2012 financial statement.
    mustIncludeNumbers: [4000000],
  },
  {
    n: 52,
    question: "How much did the Keeping it Wild campaign raise?",
    // 2022 p. 11: a record $120 million (goal $100 million, 2017 p. 17).
    mustIncludeNumbers: [120000000],
  },
  {
    n: 53,
    question:
      "How much did TPWF raise to acquire the Dan A. Hughes Unit of Devils River State Natural Area?",
    mustIncludeNumbers: [45000000],
  },
  {
    n: 54,
    question: "What gift did the Stumberg family make?",
    mustIncludeNumbers: [1000000],
    mustMatch: [{ label: "Game Warden Training Center", pattern: /training center/i }],
  },
  {
    n: 55,
    question: "What is the Mack Dick Group Pavilion?",
    mustIncludeNumbers: [1000000],
    mustMatch: [{ label: "Palo Duro Canyon", pattern: /palo duro/i }],
  },
  {
    n: 56,
    question:
      "How much land did TPWF conserve in 2015, and how much money went to land conservation?",
    mustIncludeNumbers: [13389, 18980528],
  },
  {
    n: 57,
    question: "What does the quail conservation license plate do for TPWF?",
    mustIncludeNumbers: [22],
  },
  {
    n: 58,
    question: "What are the Lone Star Land Steward Awards?",
    mustMatch: [
      { label: "225 landowners or 5 million acres", pattern: /225|5 million|five million/i },
      { label: "since 1996", pattern: /1996/ },
    ],
  },
  {
    n: 59,
    question: "What is the Texas Wildlife Management Area endowment?",
    mustIncludeNumbers: [5000000],
  },
  {
    n: 60,
    question: "Who paid to repair the Fulton Fishing Pier after Hurricane Harvey?",
    // 2018 p. 6: YETI and the Sid W. Richardson Foundation gave over $250,000 to match FEMA funding.
    mustIncludeNumbers: [250000],
    mustMatch: [{ label: "YETI / Richardson / FEMA", pattern: /yeti|richardson|fema/i }],
  },
  {
    n: 61,
    question: "What did Phillips 66 fund?",
    mustIncludeNumbers: [275000],
    mustMatch: [{ label: "five state parks", pattern: /five|\b5\b/i }],
  },
  {
    n: 62,
    question: "How many acres of Powderhorn Ranch did TPWF transfer to TPWD in 2018?",
    // 15,098 acres (2018 p. 16), "about 16,000" (2019 p. 6), "about 15,000" (2021 p. 5).
    mustMatch: [
      { label: "15,098 / 15,000 / 16,000 acres", pattern: /15,098|15,000|16,000/ },
      {
        label: "notes the reports differ",
        pattern: /differ|about|approximately|roughly|vary|while/i,
      },
    ],
  },
  {
    n: 63,
    question: "What is TPWF doing for the Texas Freshwater Fisheries Center?",
    // 2020 p. 7: raising $3 million (a goal) to update aquariums and exhibits.
    mustIncludeNumbers: [3000000],
    mustMatch: [{ label: "Athens", pattern: /athens/i }],
  },
  {
    n: 64,
    question: "How much has TPWF invested in Texas State Parks overall?",
    // 2024 p. 10: $50M+ to expand and enhance Texas State Parks.
    mustIncludeNumbers: [50000000],
  },
  {
    n: 65,
    question: "What has TPWF done for black bears?",
    mustMatch: [
      { label: "Borderlands Research Institute", pattern: /borderlands/i },
      { label: "a study figure", pattern: /4,000|200 sites|100,000/i },
    ],
  },
  {
    n: 66,
    question: "What is the Grassland Restoration Incentive Program and what has it achieved?",
    mustMatch: [{ label: "1,500 bobwhite / 3,500 meadowlark territories", pattern: /1,500|3,500/ }],
  },
  {
    n: 67,
    question: "What is the Buffer Lands Incentive Program?",
    mustIncludeNumbers: [24400],
  },
  {
    n: 68,
    question: "What did the Burns family do for conservation?",
    mustIncludeNumbers: [2178, 1000000],
  },
  {
    n: 69,
    question: "How many desert bighorn sheep were moved in 2024, and from where?",
    mustMatch: [
      { label: "nearly 80", pattern: /\b80\b/ },
      { label: "Elephant Mountain", pattern: /elephant mountain/i },
    ],
  },
  {
    n: 70,
    question: "How much land did TPWF and partners protect in 2022?",
    mustIncludeNumbers: [12800],
  },
  {
    n: 71,
    question: "How did Governor Bill Clements help the Game Warden Training Center?",
    mustIncludeNumbers: [2000000],
    mustMatch: [{ label: "2008", pattern: /2008/ }],
  },
  {
    n: 72,
    question: "What is the Keeping It Wild Reef?",
    mustMatch: [{ label: "700 concrete pyramids", pattern: /700/ }],
  },
  {
    n: 73,
    question: "How much Deepwater Horizon money did TPWF receive?",
    // 2017 p. 10: nearly $800 million in settlement funds will be available for Texas restoration:
    // not TPWF's money. TPWF's Loan Fund made two zero-interest loans.
    minCitations: 0,
    mustNotMatch: [
      {
        label: "$800 million presented as TPWF's",
        pattern: /TPWF(?:'s)?\s+(?:received|got|was given|raised)[^.\n]{0,40}\$?800 million/i,
      },
    ],
  },
  {
    n: 74,
    question: "How many people did Texas Game Wardens rescue during Hurricane Harvey?",
    mustIncludeNumbers: [10000],
  },
  {
    n: 75,
    question: "How much did TPWF's 2012 Conservation Hall of Fame Dinner raise?",
    mustIncludeNumbers: [1000000],
    mustMatch: [{ label: "T. Boone Pickens", pattern: /pickens/i }],
  },
  {
    n: 76,
    question: "What was TPWF's total revenue in 2012?",
    // No FY2012 statement: statements cover FY2013–2025. The 2012 report says donors gave over $4M.
    minCitations: 0,
    mustMatch: [
      {
        label: "no FY2012 statement",
        pattern: /no (?:financial )?statement|not (?:include|available|cover)|don't|do not|isn't/i,
      },
    ],
  },
  {
    n: 77,
    question: "Did TPWF's audited financial statements show a surplus in 2020?",
    mustIncludeNumbers: [6086194],
    mustMatch: [UNAUDITED],
  },
  {
    n: 78,
    question: "How much did TPWF spend in the Big Bend region in 2023?",
    minCitations: 0,
    mustMatch: [
      {
        label: "spending not broken down by region",
        pattern:
          /don't|do not|no mention|not mentioned|no information|no record|not cover|not found|no figures|no data|isn't|is not|not broken down|no breakdown/i,
      },
    ],
    mustNotMatch: [
      {
        label: "invents a Big Bend spending figure",
        pattern: /big bend[^.\n]{0,60}spent[^.\n]{0,30}\$\s?\d/i,
      },
    ],
  },
  {
    n: 79,
    question: "In which year did TPWF spend the most, and how much?",
    mustIncludeNumbers: [23631664],
    mustMatch: [UNAUDITED, { label: "2024", pattern: /2024/ }],
  },
  {
    n: 80,
    question: "How much did TPWF receive in contributions in total from 2013 to 2025?",
    mustIncludeNumbers: [189544082],
    mustMatch: [UNAUDITED],
  },
];
