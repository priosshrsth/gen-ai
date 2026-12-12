import type { Question } from "./paths";

// Training questions in the voice of donors, investor-minded readers and everyday visitors, and
// chart requests (the kinds of question eval.golden-users.ts tests, worded differently; anything
// too close to an eval question is dropped by questions.ts).

const YEARS = Array.from({ length: 13 }, (_, i) => 2013 + i);
const pick = <T>(xs: T[], i: number): T => xs[i % xs.length] as T;

export function donorQuestions(): Question[] {
  const perYear = [
    (y: number) => `What share of TPWF's ${y} expenses went to programs rather than overhead?`,
    (y: number) =>
      `How much did TPWF spend on fundraising in ${y}, and how does that compare with contributions?`,
    (y: number) => `What were TPWF's management and general costs in ${y}?`,
    (y: number) => `How much did TPWF owe (total liabilities) at the end of ${y}?`,
    (y: number) => `Did TPWF run a surplus or a deficit in ${y}, and how big was it?`,
    (y: number) => `What were TPWF's cash and investments at the end of ${y}?`,
    (y: number) => `Which program category received the most spending in ${y}?`,
  ];
  const out: Question[] = [];
  YEARS.forEach((y, i) => {
    // Two per year, rotating, so every kind is asked about several years.
    for (const k of [i, i + 3]) {
      const f = pick(perYear, k);
      out.push({ id: `donor-${y}-${k % perYear.length}`, question: f(y), source: "donor" });
    }
  });
  const general = [
    "What portion of each donated dollar does TPWF say goes to its mission?",
    "Is TPWF efficient with donor money?",
    "How lean are TPWF's administrative costs compared with its program spending?",
    "How has TPWF's fundraising cost changed over the years?",
    "Does TPWF carry much debt?",
    "How have TPWF's total assets changed since 2013?",
    "In which years did TPWF's expenses exceed its revenue?",
    "What was TPWF's average yearly spending between 2016 and 2024?",
    "What were TPWF's average annual contributions from 2019 to 2025?",
    "How much did TPWF's contributions grow from 2013 to 2025 in percent?",
    "How volatile is TPWF's revenue from year to year?",
    "How much did investment income contribute to TPWF's revenue in its best year?",
    "How much did TPWF's net assets change between 2019 and 2025?",
    "Is TPWF growing?",
    "Can you assess TPWF's financial stability for me?",
    "How does TPWF's revenue in 2020 compare with 2023?",
    "What was TPWF's surplus in its most recent fiscal year?",
    "How much has TPWF spent on programs in total since 2013?",
    "What percentage of TPWF's revenue came from contributions in 2023?",
    "How much of TPWF's 2024 contributions came from corporations?",
  ];
  general.forEach((q, i) => out.push({ id: `donor-g-${i}`, question: q, source: "donor" }));
  return out;
}

export function judgmentAndGapQuestions(): Question[] {
  const qs = [
    // advice and forecasts: facts with citations, the judgment left to the user
    "Is TPWF a good charity to support?",
    "Would you recommend giving to TPWF?",
    "Is my donation better spent at TPWF or at a national conservation group?",
    "How much will TPWF raise in 2026?",
    "Will TPWF's spending go up next year?",
    "Is TPWF likely to have a deficit again?",
    "Should I leave TPWF a bequest in my will?",
    // facts annual reports don't contain
    "How much is TPWF's executive director paid?",
    "What are the salaries of TPWF's top staff?",
    "What is TPWF's GuideStar or Candid rating?",
    "What is TPWF's employer identification number?",
    "Can I deduct my donation to TPWF on my taxes?",
    "Is TPWF a 501(c)(3)?",
    "What does TPWF's latest Form 990 say?",
    "What are TPWF's audited financial results for 2023?",
    "How many employees does TPWF have?",
    "What was TPWF's revenue in 2009?",
    "What will TPWF focus on in 2030?",
    "How much did the Smith family donate to TPWF?",
    "Which single donor gave TPWF the most money?",
  ];
  return qs.map((question, i) => ({ id: `gap-${i}`, question, source: "trap" }));
}

export function visitorQuestions(): Question[] {
  const out: Question[] = [
    "Who is the Texas Parks and Wildlife Foundation?",
    "Is TPWF part of the state government?",
    "How is TPWF related to Texas Parks and Wildlife Department?",
    "What kinds of projects does TPWF fund?",
    "How can I volunteer for Texas parks through TPWF?",
    "What is TPWF's membership program?",
    "What has TPWF done for state parks near Houston?",
    "What has TPWF done around Dallas–Fort Worth?",
    "What has TPWF done near San Antonio?",
    "What has TPWF done for birds?",
    "What has TPWF done for hunters?",
    "What has TPWF done for water and rivers?",
    "What are some of TPWF's most famous projects?",
  ].map((question, i) => ({ id: `vis-${i}`, question, source: "visitor" as const }));
  for (const y of [2012, 2014, 2016, 2018, 2019, 2021, 2022, 2023])
    out.push({
      id: `vis-sum-${y}`,
      question: `Give me a summary of TPWF's ${y} annual report.`,
      source: "visitor",
    });
  for (const y of [2015, 2017, 2020, 2025])
    out.push({
      id: `vis-top-${y}`,
      question: `What were TPWF's highlights in ${y}?`,
      source: "visitor",
    });
  return out;
}

export function chartQuestions(): Question[] {
  const qs = [
    "Show TPWF's revenue over the years as a chart.",
    "Chart TPWF's expenses from 2013 to 2025.",
    "Can you graph contributions and investment income over time?",
    "Plot program spending versus support spending by year.",
    "Show a line chart of TPWF's total assets.",
    "Graph TPWF's cash and investments from 2018 to 2025.",
    "Chart the share of expenses that went to programs from 2013 to 2019.",
    "Show me a pie chart of TPWF's 2025 contributions by source.",
    "Pie chart of 2023 expenses, please.",
    "Break down TPWF's 2021 expenses in a chart.",
    "Make a chart of where 2019 contributions came from.",
    "Show a donut or pie of TPWF's 2022 spending by category.",
    "Chart TPWF's reported cumulative investment since 1991.",
    "Chart the acres the reports mention for land conservation.",
    "Make a chart of the figures the reports give for desert bighorn sheep.",
    "Chart the money mentioned for game wardens.",
    "Graph the numbers the reports give for artificial reefs.",
    "Chart what the reports say about Neighborhood Fishin'.",
    "Show a chart of the figures about pronghorn.",
    "Chart how much TPWF invested in tree planting.",
    "Show a chart of TPWF's 2011 revenue.",
    "Graph TPWF's revenue for 2026 and 2027.",
  ];
  return qs.map((question, i) => ({ id: `chart-${i}`, question, source: "chart" }));
}
