import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, test } from "bun:test";

import { checkAnswer, compactHistory, type CheckDeps } from "./reports-chat.service";

const toolOutputs = [
  JSON.stringify([
    {
      cite: "[2025 annual report, p. 10]",
      value: 8000000,
      unit: "USD",
      description: "More than $8 million of equipment delivered by Gear Up for Game Wardens.",
    },
    {
      cite: "[2020 annual report, p. 6]",
      value: 20000000,
      unit: "USD",
      description: "TPWF raised about $20 million for the Game Warden Training Center.",
    },
  ]),
];
const draft =
  "TPWF has put over $8 million into game wardens in total, through Gear Up and the Training Center [2025 annual report, p. 10].";
const fixed =
  "Gear Up for Game Wardens has delivered more than $8 million of equipment [2025 annual report, p. 10], and TPWF raised about $20 million for the Training Center [2020 annual report, p. 6].";

const input = { question: "How much went to game wardens?", draft, toolOutputs };
const noRevise: CheckDeps["revise"] = () => Promise.reject(new Error("not expected"));
const noLocal: CheckDeps["localCheck"] = () => Promise.reject(new Error("not expected"));
const base = { checker: "claude" as const, revise: noRevise, localCheck: noLocal };

describe("checkAnswer", () => {
  test("shows Claude's corrected answer and says statements were corrected", async () => {
    const text = await checkAnswer(input, {
      ...base,
      factCheck: () =>
        Promise.resolve({
          issues: [{ claim: "over $8 million … in total", problem: "$8M is Gear Up only" }],
          corrected: fixed,
        }),
    });
    expect(text.startsWith(fixed)).toBe(true);
    expect(text).toContain("✅");
    expect(text).toContain("1 statement was corrected");
  });

  test("a number the fact-checker adds is still caught by the number check", async () => {
    const text = await checkAnswer(input, {
      ...base,
      factCheck: () =>
        Promise.resolve({ issues: [], corrected: `${fixed} In total, $28 million.` }),
    });
    expect(text).toContain("⚠️");
    expect(text).toContain("$28 million");
  });

  test("when Claude is unavailable, the local check flags sentences inline instead", async () => {
    const text = await checkAnswer(input, {
      ...base,
      factCheck: () => Promise.reject(new Error("claude timed out")),
      localCheck: (answer) =>
        Promise.resolve({
          checked: 1,
          flagged: [
            { text: answer, cites: [], verdict: "partial", problem: "$8M is Gear Up only." },
          ],
        }),
    });
    expect(text.startsWith(`${draft} ⚠️`)).toBe(true);
    expect(text).toContain("Fact-check (local model):** 1 of 1 statements could not be confirmed");
    expect(text).toContain("$8M is Gear Up only.");
  });

  test("when local check flags claims and repairClaims fixes them, returns the repaired answer", async () => {
    let checks = 0;
    const text = await checkAnswer(input, {
      ...base,
      checker: "local",
      factCheck: () => Promise.reject(new Error("claude should not run")),
      localCheck: (answer) => {
        checks++;
        return Promise.resolve(
          checks === 1
            ? {
                checked: 1,
                flagged: [
                  { text: answer, cites: [], verdict: "partial", problem: "$8M is Gear Up only." },
                ],
              }
            : { checked: 1, flagged: [] },
        );
      },
      repairClaims: () => Promise.resolve(fixed),
    });
    expect(text.startsWith(fixed)).toBe(true);
    expect(text).toContain("1 statement was corrected before showing");
    expect(text).not.toContain("⚠️");
  });

  test("when every check fails, says the statements were not checked", async () => {
    const text = await checkAnswer(input, {
      ...base,
      factCheck: () => Promise.reject(new Error("claude timed out")),
      localCheck: () => Promise.reject(new Error("ollama down")),
    });
    expect(text.startsWith(draft)).toBe(true);
    expect(text).toContain("Fact-check unavailable");
  });
});

describe("compactHistory", () => {
  test("replaces tool outputs from earlier turns while preserving current turn messages", () => {
    const msgs = [
      new HumanMessage("Turn 1"),
      new AIMessage("Calling tool"),
      new ToolMessage({
        content: "HUGE JSON PAYLOAD ".repeat(500),
        tool_call_id: "c1",
        name: "get_financials",
      }),
      new AIMessage("Turn 1 answer"),
      new HumanMessage("Turn 2"),
      new ToolMessage({ content: "Fresh tool output", tool_call_id: "c2", name: "get_page" }),
    ];
    const compacted = compactHistory(msgs);
    expect(compacted[2]?.content).toContain("omitted");
    expect(compacted[3]?.content).toBe("Turn 1 answer");
    expect(compacted[5]?.content).toBe("Fresh tool output");
  });
});
