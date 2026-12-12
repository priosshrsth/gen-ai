import { join } from "node:path";

// Everything the fine-tune pipeline writes: data/tpwf/finetune/ (questions, traces, dataset).
export const OUT_DIR = join(import.meta.dir, "../../../../data/tpwf/finetune");

export type Question = {
  id: string;
  question: string;
  source: "figure" | "financials" | "region" | "trap" | "donor" | "visitor" | "chart";
};
