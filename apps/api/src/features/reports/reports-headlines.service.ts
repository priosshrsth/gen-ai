import { findFigures, type FindFiguresResult } from "./reports.service";
import type { FigureItem } from "./reports.search-utils";

// Organization-wide totals the reports print in their own words ("In 2025, TPWF invested over
// $15 million", "more than $170 million since 1991"). They aren't statement lines, but people
// asking "how much did TPWF invest" usually mean them.
const HEADLINE =
  /since (?:its founding|1991)|quarter[- ]century|\bin (?:19|20)\d\d,? (?:TPWF|the foundation)|all told|own \d{4} investment|in projects in \d{4}|(?:raised|invested|gave) (?:over |more than |nearly )?\$[\d.,]+ (?:million|billion)?[^.]{0,60}\bin (?:19|20)\d\d\b/i;
const PROGRAM_SPECIFIC =
  /state parks?|hatcher|game warden|gear up|palo pinto|campaign|land acquisition|asset|\blead\b/i;

// One project's multi-year fundraising ("$20 million from 2008 to its completion in 2020 to build…").
const ONE_PROJECT = /from (?:19|20)\d\d to|to (?:build|acquire|create|repair)|training center/i;

export async function headlineFigures(
  fromYear?: number,
  toYear?: number,
  signal?: AbortSignal,
  limit = 15,
): Promise<FindFiguresResult> {
  const { items } = await findFigures(
    {
      query: "TPWF invested or raised in total, since 1991 or in the year",
      unit: "USD",
      fromYear,
      toYear,
      limit,
    },
    signal,
  );
  const text = (i: FigureItem) => `${i.description} ${i.whoseMoney ?? ""}`;
  return {
    items: items.filter(
      (i) =>
        /invest|rais/i.test(i.kind ?? "") &&
        HEADLINE.test(text(i)) &&
        !PROGRAM_SPECIFIC.test(i.whoseMoney ?? "") &&
        !ONE_PROJECT.test(i.description),
    ),
  };
}
