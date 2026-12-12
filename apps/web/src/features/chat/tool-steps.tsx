"use client";

import type { UIMessage } from "ai";
import { Check, LoaderCircle, TriangleAlert } from "lucide-react";

// What the agent is doing while an answer is prepared: each tool call as a step, then
// "checking" while the server verifies the held answer (numbers, citations, fact-check).

const LABELS: Record<string, string> = {
  get_financials: "Reading the financial statements",
  show_chart: "Building a chart",
  find_figures: "Looking up figures",
  search_reports: "Searching the reports",
  get_page: "Reading a report page",
};

type Step = { id: string; name: string; detail: string; state: "running" | "done" | "error" };

function detailOf(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const i = input as Record<string, unknown>;
  const years =
    typeof i.fromYear === "number" && typeof i.toYear === "number"
      ? i.fromYear === i.toYear
        ? `FY ${i.fromYear}`
        : `FY ${i.fromYear}–${i.toYear}`
      : typeof i.year === "number"
        ? `${i.year}${typeof i.page === "number" ? `, p. ${i.page}` : ""}`
        : "";
  const query = typeof i.query === "string" ? `“${i.query}”` : "";
  return [query, years].filter(Boolean).join(" · ");
}

export function toolSteps(message: UIMessage): Step[] {
  const steps: Step[] = [];
  for (const part of message.parts) {
    const name =
      part.type === "dynamic-tool"
        ? part.toolName
        : part.type.startsWith("tool-")
          ? part.type.slice("tool-".length)
          : null;
    if (!name || !("toolCallId" in part) || !("state" in part)) continue;
    steps.push({
      id: part.toolCallId,
      name,
      detail: detailOf("input" in part ? part.input : undefined),
      state:
        part.state === "output-error"
          ? "error"
          : part.state === "output-available"
            ? "done"
            : "running",
    });
  }
  return steps;
}

export function ToolSteps({ steps, checking }: { steps: Step[]; checking: boolean }) {
  if (!steps.length && !checking) return null;
  return (
    <ol className="mb-3 space-y-1 text-sm text-muted" aria-label="Steps">
      {steps.map((s) => (
        <li key={s.id} className="flex items-center gap-2">
          {s.state === "running" ? (
            <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
          ) : s.state === "error" ? (
            <TriangleAlert className="size-3.5" aria-hidden />
          ) : (
            <Check className="size-3.5" aria-hidden />
          )}
          <span className={s.state === "running" ? "text-shimmer" : undefined}>
            {LABELS[s.name] ?? s.name}
          </span>
          {s.detail && <span className="truncate opacity-70">{s.detail}</span>}
        </li>
      ))}
      {checking && (
        <li className="flex items-center gap-2">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
          <span className="text-shimmer">Checking the answer against the reports</span>
        </li>
      )}
    </ol>
  );
}
