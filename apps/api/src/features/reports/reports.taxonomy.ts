// Fixed lists the extraction tags with and the agent filters by. Fixed, so a filter is an exact
// match: the model picks from these names instead of guessing how a report spelled a place.

// Texas Parks and Wildlife's seven travel regions, plus "statewide" for work that isn't local.
export const REGIONS = {
  big_bend_country: "Big Bend Country (far West Texas: Big Bend, Davis Mountains, El Paso)",
  gulf_coast: "Gulf Coast (the coast and bays: Galveston, Rockport, Corpus Christi, Matagorda)",
  hill_country: "Hill Country (Austin, San Antonio, Edwards Plateau, Llano, Pedernales)",
  panhandle_plains: "Panhandle Plains (Amarillo, Lubbock, Palo Duro Canyon, Caprock)",
  pineywoods: "Pineywoods (East Texas forests: Tyler, Nacogdoches, Sam Houston NF)",
  prairies_lakes: "Prairies and Lakes (Dallas-Fort Worth, Waco, Central Texas prairies)",
  south_texas_plains: "South Texas Plains (Brush Country, Rio Grande Valley, Laredo)",
  statewide: "Statewide (all of Texas, or no specific place)",
} as const;

// The "fields" TPWF funds.
export const PROGRAMS = {
  land_habitat: "Land and habitat conservation: land acquisition, easements, habitat restoration",
  wildlife: "Wildlife: species recovery and research (bighorn sheep, pronghorn, quail, birds…)",
  fisheries_water:
    "Fisheries, rivers, bays and coastal waters: hatcheries, artificial reefs, oyster reefs",
  state_parks: "State parks: park facilities, acquisitions, access and accessibility",
  game_wardens: "Game wardens and law enforcement: equipment, training center, K-9 teams",
  outdoor_education:
    "Outdoor education and engagement: kids, families, hunting/fishing education, outreach",
  operations: "Foundation operations: fundraising, events, administration",
} as const;

export type Region = keyof typeof REGIONS;
export type Program = keyof typeof PROGRAMS;

export const REGION_IDS = Object.keys(REGIONS) as [Region, ...Region[]];
export const PROGRAM_IDS = Object.keys(PROGRAMS) as [Program, ...Program[]];

export const describeList = (list: Record<string, string>) =>
  Object.entries(list)
    .map(([id, label]) => `- ${id}: ${label}`)
    .join("\n");

// Program lines in the financial statements, mapped to program areas by hand (lower-cased label →
// area), only where the reports make the field certain. null: the line isn't one field.
//   2013–2018: "Grants" / "Direct Project Cost and Scholarships": kinds of spending, not fields.
//   2019–2024: "Conserve" / "Engage" / "Lead" / "Steward": TPWF's own pillars, never defined in
//              the reports, so not mapped (a guess would be a wrong answer).
//   2025: "Gear Up" is the Gear Up for Game Wardens program (2019, 2021, 2023 reports);
//         "Outreach & Education" is the field by name; "Stewards" is Stewards of the Wild, TPWF's
//         young professionals' group, and "Conservation" spans several fields.
// Kept in code, not left to the extraction model, which guessed these inconsistently.
// scripts/reports/ingest.ts warns about labels missing here.
export const PROGRAM_LINE_AREAS: Record<string, Program | null> = {
  grants: null,
  "direct project cost and scholarships": null,
  conserve: null,
  engage: null,
  lead: null,
  steward: null,
  conservation: null,
  stewards: null,
  "gear up": "game_wardens",
  "outreach & education": "outdoor_education",
};

/** The program area for a statement line label: a Program, null (not a field), or undefined (unknown label). */
export function programAreaForLine(label: string): Program | null | undefined {
  return PROGRAM_LINE_AREAS[label.trim().toLowerCase().replace(/\s+/g, " ")];
}
