import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, test } from "bun:test";

import {
  caveatReminder,
  currentTurnToolOutputs,
  isVerifyFeedback,
  runDeterministicVerify,
  verifyFeedbackMessage,
} from "./reports.graph-helpers";

describe("reports.graph-helpers", () => {
  test("currentTurnToolOutputs extracts only tool results from the current user turn", () => {
    const msgs = [
      new HumanMessage("Turn 1"),
      new ToolMessage({ content: "Old output", tool_call_id: "t1", name: "find_figures" }),
      new AIMessage("Turn 1 answer"),
      new HumanMessage("Turn 2"),
      new ToolMessage({ content: "Fresh output 1", tool_call_id: "t2", name: "get_financials" }),
      new AIMessage("Draft with bad cite"),
      verifyFeedbackMessage(["Invalid citation: [2017 annual report, p. 6]"]),
      new ToolMessage({ content: "Fresh output 2", tool_call_id: "t3", name: "get_page" }),
    ];
    expect(isVerifyFeedback(msgs[6] as HumanMessage)).toBe(true);
    expect(currentTurnToolOutputs(msgs)).toEqual(["Fresh output 1", "Fresh output 2"]);
  });

  test("caveatReminder surfaces active caveats present in turn tool outputs", () => {
    const reminder = caveatReminder([
      "FINANCIAL STATEMENTS — 2019–2025\nFY 2020 [2021 annual report, p. 12]\n  RESTATED: 2020 was restated.\nMISSING YEARS: 2013",
      "- [2024 annual report, p. 7] $6,300,000 (CUMULATIVE: multi-year 2017–2024 | NOT TPWF money: partner)",
    ]);
    expect(reminder).toContain("condensed and unaudited");
    expect(reminder).toContain("2020");
    expect(reminder).toContain("2013");
    expect(reminder).toContain("CUMULATIVE");
    expect(reminder).toContain("NOT solely TPWF");
  });

  test("runDeterministicVerify catches unverified numbers, bad citations, and missing caveats", () => {
    const toolOut = [
      "FINANCIAL STATEMENTS — 2025–2025\nFY 2025 [2025 annual report, p. 11]\n  Revenue: $27,699,401",
    ];
    const problems = runDeterministicVerify(
      "In 2025 TPWF received $99,999,999 [2025 annual report, p. 11].",
      toolOut,
    );
    expect(problems.some((p) => p.includes("$99,999,999"))).toBe(true);
    expect(problems.some((p) => p.includes("unaudited"))).toBe(true);
  });
});
