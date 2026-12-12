import type { UIMessageChunk } from "ai";

import {
  buildChart,
  chartRequestSchema,
  colorCount,
  toOpenUI,
  type ChartRequest,
} from "./reports-charts";
import { getFinancialsTool, showChartTool } from "./reports.tool";

const MIN_TREND_YEARS = 3;

/** The chart a tool call asks for: show_chart's input, or a revenue/expenses trend for a multi-year get_financials. */
// The automatic revenue/expenses chart only when the question is about the finances: a question
// about tree planting that happens to call get_financials must not get a revenue chart.
const FINANCIAL_QUESTION =
  /\b(?:revenue|expens|spen[dt]|income|contribution|net assets|financ|budget|surplus|deficit|assets)/i;

function chartFor(toolName: string, input: unknown, question: string): ChartRequest | null {
  if (toolName === showChartTool.name) {
    const request = chartRequestSchema.safeParse(input);
    return request.success ? request.data : null;
  }
  if (toolName === getFinancialsTool.name && FINANCIAL_QUESTION.test(question)) {
    const { fromYear, toYear } = (input ?? {}) as { fromYear?: unknown; toYear?: unknown };
    if (typeof fromYear !== "number" || typeof toYear !== "number") return null;
    if (toYear - fromYear + 1 < MIN_TREND_YEARS) return null;
    return { kind: "trend", metrics: ["revenue", "expenses"], fromYear, toYear };
  }
  return null;
}

/**
 * Sends charts to the browser as OpenUI Lang programs in `data-openui` parts, built here from the
 * report data (the model never writes chart numbers). A chart comes from show_chart, or by itself
 * when get_financials covers several years (a small model often forgets the optional show_chart).
 * One chart per request kind, so a repeated or retried call doesn't draw it twice.
 */
export function attachCharts(question = ""): TransformStream<UIMessageChunk, UIMessageChunk> {
  const shown = new Set<string>();
  return new TransformStream({
    async transform(chunk, controller) {
      controller.enqueue(chunk);
      if (chunk.type !== "tool-input-available") return;
      const request = chartFor(chunk.toolName, chunk.input, question);
      if (!request) return;
      const key = JSON.stringify(request);
      if (shown.has(key)) return;
      shown.add(key);
      try {
        const chart = await buildChart(request);
        controller.enqueue({
          type: "data-openui",
          id: chunk.toolCallId,
          data: {
            title: chart.title,
            program: toOpenUI(chart),
            series: colorCount(chart),
          },
        });
      } catch {
        // No chart; show_chart itself reports the failure to the model.
      }
    },
  });
}
