import { NoChartData, type Chart, type ChartRequest } from "./reports-charts.model";
import type { FigureItem } from "./reports.search-utils";
import { findFigures } from "./reports.service";

// A chart of the figures the reports state about one topic ("tree planting", "oyster reefs").
// Each bar is one figure as the report states it (its year, value and flags), never a sum: they
// are individual mentions, often of different things. A figure is kept only if its own text
// names the topic, so a vague search can't put an unrelated number in the chart.

// Words that say what kind of number is wanted, not what it's about.
const GENERIC = new Set(
  "show chart graph plot money much many total invest invested investment investing spend spent spending fund funded funding funds raise raised raising dollars amount amounts number numbers figures over years year tpwf foundation texas report reports for the and with from into what how did has have".split(
    " ",
  ),
);

/** The topic's own words, cut to a stem: "tree planting" → ["tree", "plant"]. */
export function topicStems(topic: string): string[] {
  return (topic.toLowerCase().match(/[a-z]+/g) ?? [])
    .filter((w) => w.length >= 3 && !GENERIC.has(w))
    .map((w) => w.replace(/(?:ings?|ed|es|s)$/, "").slice(0, 6))
    .filter((w) => w.length >= 3);
}

const mentions = (f: FigureItem, stems: string[]) => {
  const text = `${f.description} ${f.quote} ${f.project ?? ""} ${f.places ?? ""}`.toLowerCase();
  return stems.every((s) => text.includes(s));
};

const fmt = (f: FigureItem) =>
  f.unit === "USD"
    ? `$${Math.round(f.value).toLocaleString("en-US")}`
    : `${f.value.toLocaleString("en-US")} ${f.unit}`;

function flags(f: FigureItem): string {
  return [
    f.approximate ? "at least / about" : null,
    f.cumulative ?? null,
    f.kind === "goal" ? "a fundraising goal, not money raised" : null,
    f.whoseMoney && !f.whoseMoney.startsWith("TPWF") ? f.whoseMoney : null,
  ]
    .filter(Boolean)
    .join("; ");
}

/** No figure in the asked unit: say so, and what the reports do state on the topic in other units. */
async function noData(topic: string, stems: string[], unit?: string): Promise<NoChartData> {
  const other = unit
    ? (await findFigures({ query: topic, limit: 25 })).items.filter((f) => mentions(f, stems))
    : [];
  const what = unit === "USD" ? "dollar " : unit ? `${unit} ` : "";
  const known = other
    .slice(0, 4)
    .map((f) => `${fmt(f)} ${f.cite} (${f.description})`)
    .join("; ");
  return new NoChartData(
    `The reports state no ${what}figures about "${topic}".${known ? ` They do state: ${known}.` : ""}`,
  );
}

export async function topicFigures(r: ChartRequest): Promise<Chart> {
  const topic = (r.topic ?? "").trim();
  const stems = topicStems(topic);
  if (!stems.length)
    throw new NoChartData(
      "No topic given: say what the figures should be about, e.g. 'tree planting'.",
    );
  const { items } = await findFigures({ query: topic, unit: r.unit, limit: 25 });
  const relevant = items.filter((f) => mentions(f, stems));
  if (!relevant.length) throw await noData(topic, stems, r.unit);

  // One unit per chart: the one asked for, else the one most figures use.
  const counts = Map.groupBy(relevant, (f) => f.unit);
  // Ties go to a unit that names the topic ("trees" for tree planting), then to dollars.
  const score = ([u, fs]: [string, FigureItem[]]) =>
    fs.length * 10 +
    (stems.some((st) => u.toLowerCase().includes(st)) ? 5 : 0) +
    (u === "USD" ? 1 : 0);
  const unit =
    r.unit && counts.has(r.unit)
      ? r.unit
      : ([...counts].toSorted((a, b) => score(b) - score(a))[0]?.[0] ?? "USD");
  const shown = (counts.get(unit) ?? []).toSorted((a, b) => a.cite.localeCompare(b.cite));
  const others = [...counts]
    .filter(([u]) => u !== unit)
    .map(([u, fs]) => `${fs.length} figure${fs.length > 1 ? "s" : ""} in ${u}`);

  const year = (f: FigureItem) => /\[(\d{4})/.exec(f.cite)?.[1] ?? "";
  const seen = new Map<string, number>();
  const labels = shown.map((f) => {
    const n = (seen.get(year(f)) ?? 0) + 1;
    seen.set(year(f), n);
    return n > 1 ? `${year(f)} report (${n})` : `${year(f)} report`;
  });
  return {
    title: `What the reports state about ${topic} (${unit === "USD" ? "dollars" : unit})`,
    form: "bar",
    unit,
    labels,
    series: [{ name: unit === "USD" ? "Amount" : unit, values: shown.map((f) => f.value) }],
    table: shown.map((f, i) => ({
      label: labels[i] ?? "",
      values: [fmt(f)],
      cite: f.cite,
      note: [f.description, flags(f)].filter(Boolean).join(" — "),
    })),
    labelHeader: "Report",
    noteHeader: "What it is",
    caveat:
      "Each bar is one figure as a report states it, not a total: they can describe different " +
      "projects or overlap, so don't add them up." +
      (others.length
        ? ` The reports also state ${others.join(", ")} on this topic (not shown).`
        : ""),
  };
}
