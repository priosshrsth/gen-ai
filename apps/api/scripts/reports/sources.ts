import type { ReportSource } from "#src/features/reports/reports.extraction";

// The report data lives at the repo root: data/tpwf/{reports.json, pdf/, extracted/}.
export const DATA_DIR = new URL("../../../../data/tpwf", import.meta.url).pathname;

export const extractedPath = (year: number) => `${DATA_DIR}/extracted/${year}.json`;

export async function loadSources(): Promise<ReportSource[]> {
  return (await Bun.file(`${DATA_DIR}/reports.json`).json()) as ReportSource[];
}
