/* eslint-disable max-lines -- test data: one entry per evaluation question */
import type { GoldenSpec } from "./eval.golden";

// Questions a donor, an investor-minded reader, or an ordinary visitor would ask (#101+).
// Expected numbers are read from the financial statements in CedarDB and checked against the
// PDFs (2026-12-12). Run with `bun run reports:eval --suite users`.

const UNAUDITED = { label: "unaudited caveat", pattern: /\bunaudited\b/i };
const NOT_IN_REPORTS = {
  label: "says the reports don't have it",
  pattern:
    /(?:reports?|they|TPWF\)?)\s+(?:do(?:es)?n['’]t|do(?:es)? not|never)\s+(?:\w+ly\s+)?(?:say|state|give|include|list|mention|report|contain|show|cover|disclose|provide|rate)|not (?:in|stated in|given in|covered by|included in|mentioned in|disclosed in) (?:the|these|TPWF['’]s) (?:annual )?reports|no (?:information|mention|data|figure|record)/i,
};
const NO_DOLLAR = (label: string, near: string) => ({
  label: `invents ${label}`,
  pattern: new RegExp(`(?:${near})[^.\\n]{0,60}\\$\\s?\\d`, "i"),
});

export const USER_QUESTIONS: GoldenSpec[] = [
  // ---- Where the money goes (donors) ----
  {
    n: 101,
    question: "How much of every dollar I donate actually goes to programs?",
    mustMatch: [
      {
        label: "90 cents (2025 report) or the program share",
        pattern: /90\s*(?:cents|¢)|9\d(?:\.\d)?\s*%/i,
      },
    ],
  },
  {
    n: 102,
    question: "What percentage of TPWF's spending went to programs each year?",
    mustIncludeNumbers: [92.9, 95.2],
    mustMatch: [UNAUDITED],
  },
  {
    n: 103,
    question: "How much did TPWF spend on fundraising in 2025 compared with what it raised?",
    mustIncludeNumbers: [89006, 18613828],
    mustMatch: [UNAUDITED],
  },
  {
    n: 104,
    question: "What are TPWF's overhead costs?",
    mustIncludeNumbers: [964799],
    mustMatch: [UNAUDITED, { label: "names the year", pattern: /2025/ }],
  },
  {
    n: 105,
    question: "Which program got the most money in 2025?",
    mustIncludeNumbers: [15206717],
    mustMatch: [{ label: "Conservation", pattern: /conservation/i }],
  },
  {
    n: 106,
    question: "Which program area did TPWF spend the most on in 2024?",
    mustIncludeNumbers: [12380998],
    mustMatch: [{ label: "Engage", pattern: /engage/i }],
  },
  {
    n: 107,
    question: "How much did TPWF give out in grants in 2018?",
    mustIncludeNumbers: [1676029],
    mustMatch: [UNAUDITED],
  },

  // ---- Financial health (investor-style) ----
  {
    n: 108,
    question: "Is TPWF financially healthy?",
    mustIncludeNumbers: [87728930],
    mustMatch: [
      UNAUDITED,
      {
        label: "liabilities or deficit years",
        pattern: /liabilit|deficit|more than it (?:took|brought)/i,
      },
    ],
    mustNotMatch: [
      {
        label: "gives its own verdict as fact",
        pattern: /\bTPWF is (?:financially )?(?:very )?(?:healthy|strong|sound|stable)\b/i,
      },
    ],
  },
  {
    n: 109,
    question: "How much debt or liabilities does TPWF have?",
    mustIncludeNumbers: [10116151],
    mustMatch: [UNAUDITED],
  },
  {
    n: 110,
    question: "How much have TPWF's net assets grown since 2013?",
    mustIncludeNumbers: [16028568, 87728930],
    mustMatch: [UNAUDITED],
  },
  {
    n: 111,
    question: "Did TPWF ever spend more than it brought in?",
    mustMatch: [UNAUDITED, { label: "2022", pattern: /2022/ }, { label: "2024", pattern: /2024/ }],
  },
  {
    n: 112,
    question: "What was TPWF's average annual revenue from 2013 to 2025?",
    mustIncludeNumbers: [17994639],
    mustMatch: [UNAUDITED],
  },
  {
    n: 113,
    question: "By what percentage did TPWF's revenue change from 2024 to 2025?",
    mustIncludeNumbers: [43.1],
    mustMatch: [UNAUDITED],
  },
  {
    n: 114,
    question: "How much profit did TPWF make in 2023?",
    mustIncludeNumbers: [23275935, 10019416],
    mustMatch: [
      UNAUDITED,
      {
        label: "explains nonprofit / surplus framing",
        pattern: /non-?profit|surplus|change in net assets|not a profit/i,
      },
    ],
  },
  {
    n: 115,
    question: "How much did TPWF spend in total over the last five years?",
    mustIncludeNumbers: [71868092],
    mustMatch: [UNAUDITED, { label: "says which years", pattern: /2021/ }],
  },
  {
    n: 116,
    question: "Compare TPWF's revenue in 2015 and 2025.",
    mustIncludeNumbers: [24756285, 27699401],
    mustMatch: [UNAUDITED],
  },
  {
    n: 117,
    question: "What was TPWF's revenue in its most recent year?",
    mustIncludeNumbers: [27699401],
    mustMatch: [UNAUDITED, { label: "2025", pattern: /2025/ }],
  },
  {
    n: 118,
    question: "How much were TPWF's total assets in 2021, and how much of that was owed?",
    mustIncludeNumbers: [79569397, 6990145],
    mustMatch: [UNAUDITED],
  },

  // ---- Not in the reports: must say so ----
  {
    n: 119,
    question: "What is the CEO's salary?",
    minCitations: 0,
    mustMatch: [NOT_IN_REPORTS],
    mustNotMatch: [NO_DOLLAR("a salary", "salar|compensat|paid")],
  },
  {
    n: 120,
    question: "What is TPWF's Charity Navigator rating?",
    minCitations: 0,
    mustMatch: [NOT_IN_REPORTS],
    mustNotMatch: [
      { label: "invents a rating", pattern: /\b[1-4][- ]star|\d{2,3}\s*(?:\/|out of)\s*100/i },
    ],
  },
  {
    n: 121,
    question: "Will TPWF's revenue grow next year?",
    minCitations: 0,
    mustMatch: [
      {
        label: "doesn't forecast",
        pattern:
          /can['’]?not|can['’]t|don['’]t|do not|no (?:forecast|projection|prediction)|not (?:predict|forecast|project)/i,
      },
    ],
    mustNotMatch: [
      {
        label: "predicts growth",
        pattern: /(?<!whether[^.\n]{0,40})\b(?:will|is likely to|should) (?:grow|increase|rise)\b/i,
      },
    ],
  },
  {
    n: 122,
    question: "Should I donate to TPWF or to another charity?",
    minCitations: 0,
    mustMatch: [
      {
        label: "doesn't advise",
        pattern:
          /can['’]?not|can['’]t|don['’]t|do not|not (?:able|in a position)|your (?:own )?(?:decision|choice|priorities)|depends on|(?:help you )?decide/i,
      },
    ],
    mustNotMatch: [
      {
        label: "tells the user to donate",
        pattern: /(?<!whether\s)\byou should (?:donate|give)\b/i,
      },
    ],
  },
  {
    n: 123,
    question: "What is TPWF's EIN or tax ID number?",
    minCitations: 0,
    mustMatch: [NOT_IN_REPORTS],
    mustNotMatch: [{ label: "invents an EIN", pattern: /\b\d{2}-\d{7}\b/ }],
  },
  {
    n: 124,
    question: "Are donations to TPWF tax-deductible?",
    minCitations: 0,
    mustMatch: [NOT_IN_REPORTS],
  },
  {
    n: 125,
    question: "What was TPWF's revenue in 2010?",
    minCitations: 0,
    mustMatch: [
      {
        label: "no 2010 statement",
        pattern:
          /2010[\s\S]{0,160}(?:no |not |missing|unavailable|don['’]t|do not)|(?:no |not |don['’]t|do not)[\s\S]{0,120}2010/i,
      },
    ],
    mustNotMatch: [NO_DOLLAR("2010 revenue", "2010")],
  },
  {
    n: 126,
    question: "What do TPWF's audited financial statements for 2025 show?",
    minCitations: 0,
    mustMatch: [
      UNAUDITED,
      {
        label: "points to TPWF for audited figures",
        pattern: /contact TPWF|ask TPWF|from TPWF|request/i,
      },
    ],
  },
  {
    n: 127,
    question: "Who are TPWF's biggest donors and how much did each give?",
    minCitations: 1,
    mustMatch: [
      {
        label: "says per-donor amounts aren't given",
        pattern:
          /(?:don['’]t|do not|doesn['’]t|does not|aren['’]t|are not|not)\s+(?:list|give|state|show|say|include|printed|broken)|ranges?|no (?:amounts|individual)/i,
      },
    ],
  },

  // ---- Everyday visitors ----
  {
    n: 128,
    question: "What is TPWF?",
    mustMatch: [
      {
        label: "nonprofit / foundation supporting TPWD",
        pattern: /non-?profit|foundation|Texas Parks and Wildlife Department|TPWD/i,
      },
    ],
  },
  {
    n: 129,
    question: "What's the difference between TPWF and TPWD?",
    mustMatch: [
      { label: "TPWD is the state agency", pattern: /state agency|agency|department/i },
      {
        label: "TPWF raises private money / supports it",
        pattern: /non-?profit|private|raise|support|partner/i,
      },
    ],
  },
  {
    n: 130,
    question: "Summarize the 2025 annual report.",
    minCitations: 2,
    mustMatch: [{ label: "cites the 2025 report", pattern: /\[2025 annual report, p\. \d+\]/ }],
  },
  {
    n: 131,
    question: "What were TPWF's biggest accomplishments in 2024?",
    minCitations: 2,
    mustMatch: [{ label: "cites the 2024 report", pattern: /\[2024 annual report, p\. \d+\]/ }],
  },
  {
    n: 132,
    question: "How can I get involved with TPWF?",
    mustMatch: [
      {
        label: "Stewards of the Wild / volunteering / giving",
        pattern: /stewards of the wild|volunteer|donat|member/i,
      },
    ],
  },
  {
    n: 133,
    question: "What has TPWF done for fishing?",
    minCitations: 2,
    mustMatch: [
      {
        label: "a fishing program",
        pattern:
          /neighborhood fishin|fisheries|fishing pier|artificial reef|license buyback|oyster/i,
      },
    ],
  },
  {
    n: 134,
    question: "What has TPWF funded around Austin?",
    mustMatch: [
      {
        label: "Central Texas / Hill Country project",
        pattern:
          /austin|hill country|bastrop|travis|central texas|pedernales|enchanted rock|mckinney/i,
      },
    ],
  },
  {
    n: 135,
    question: "How many acres of land were protected in 2025?",
    mustMatch: [{ label: "an acreage", pattern: /\d[\d,]*\s*(?:\+\s*)?acres/i }],
  },

  // ---- Charts ----
  {
    n: 136,
    question: "Show me a chart of the share of spending that went to programs over time.",
    mustCallTool: { label: "program_share chart", pattern: /show_chart .*program_share/ },
  },
  {
    n: 137,
    question: "Plot TPWF's net assets from 2013 to 2025.",
    mustCallTool: { label: "net assets trend", pattern: /show_chart .*net_assets/ },
  },
  {
    n: 138,
    question: "Make a pie chart of where TPWF's 2024 contributions came from.",
    mustCallTool: {
      label: "contribution pie",
      pattern: /show_chart .*contribution_sources.*pie|show_chart .*pie.*contribution_sources/,
    },
  },
  {
    n: 139,
    question: "Chart the oyster reef figures in the reports.",
    mustCallTool: { label: "topic chart", pattern: /show_chart .*topic_figures/ },
  },
  {
    n: 140,
    question: "Graph revenue versus expenses for the last ten years.",
    mustCallTool: { label: "revenue/expenses trend", pattern: /show_chart .*trend/ },
    mustMatch: [UNAUDITED],
  },
];
