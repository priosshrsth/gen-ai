import { expect, test } from "bun:test";

import {
  graderPrompt,
  partialJsonString,
  readClaudeStream,
  type GradeProgress,
} from "./claude-grader.service";

// Lines shaped like `claude -p --output-format=stream-json --include-partial-messages` output
// (captured from a real run, trimmed to the fields we read).
const event = (e: unknown) => JSON.stringify({ type: "stream_event", event: e });
const start = (index: number, name: string) =>
  event({ type: "content_block_start", index, content_block: { type: "tool_use", name } });
const delta = (index: number, partial_json: string) =>
  event({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json } });
const result = (structured_output: unknown, is_error = false) =>
  JSON.stringify({ type: "result", is_error, structured_output, result: "boom" });

async function run(lines: string[]) {
  const events: GradeProgress[] = [];
  const gen = readClaudeStream(
    (async function* () {
      await Promise.resolve();
      yield* lines;
    })(),
  );
  let step = await gen.next();
  while (!step.done) {
    events.push(step.value);
    step = await gen.next();
  }
  return { events, grade: step.value };
}

const text = (events: GradeProgress[], type: "notes" | "coach") =>
  events.flatMap((e) => (e.type === type ? [e.delta] : [])).join("");
const notes = (events: GradeProgress[]) => text(events, "notes");

test("streams the verdict, then the notes, then the follow-up as they arrive", async () => {
  const { events, grade } = await run([
    JSON.stringify({ type: "system", subtype: "init" }),
    start(0, "Read"),
    delta(0, '{"file_path": "apps/api/src/llm/model.ts"}'), // not the output block: ignored
    start(1, "StructuredOutput"),
    delta(1, '{"verdict": "par'),
    delta(1, 'tial", "notes": "Right idea.\\'), // cut inside an escape
    delta(1, 'nMissing \\"why\\".'),
    delta(1, '", "followUp": "Try '),
    delta(1, 'it."}'),
    result({ verdict: "partial", notes: 'Right idea.\nMissing "why".', followUp: "Try it." }),
  ]);
  expect(grade).toEqual({
    verdict: "partial",
    notes: 'Right idea.\nMissing "why".',
    followUp: "Try it.",
  });
  expect(events.map((e) => e.type)).toEqual([
    "status", // reading code
    "status", // writing feedback
    "verdict",
    "notes",
    "notes",
    "coach",
    "coach",
  ]);
  expect(events[2]).toEqual({ type: "verdict", verdict: "partial" });
  expect(notes(events)).toBe('Right idea.\nMissing "why".');
  expect(text(events, "coach")).toBe("Try it.");
});

test("fills in text the deltas missed from the final result", async () => {
  const { events } = await run([
    start(0, "StructuredOutput"),
    result({ verdict: "gap", notes: "Start here.", followUp: "Then this." }),
  ]);
  expect(notes(events)).toBe("Start here.");
  expect(text(events, "coach")).toBe("Then this.");
});

test("throws when Claude reports an error", () =>
  expect(run([result(null, true)])).rejects.toThrow("Claude failed: boom"));

test("throws on a grade outside the schema", () =>
  expect(run([result({ verdict: "great", notes: "x", followUp: "y" })])).rejects.toThrow("schema"));

test("returns null when the stream ends without a result", async () => {
  expect((await run(["not json", start(0, "StructuredOutput")])).grade).toBeNull();
});

test("partialJsonString reads cut-off JSON strings", () => {
  expect(partialJsonString('{"notes": "ab', "notes")).toEqual({ text: "ab", complete: false });
  expect(partialJsonString('{"notes": "a\\u00e9"}', "notes")).toEqual({
    text: "aé",
    complete: true,
  });
  expect(partialJsonString('{"notes": "a\\u00', "notes")).toEqual({ text: "a", complete: false });
  expect(partialJsonString('{"verdict": "solid"', "notes")).toBeNull();
});

test("graderPrompt includes the question's rubric only when it has one", () => {
  const input = { prompt: "Q?", refs: [], answer: "A.", confidence: null };
  expect(graderPrompt({ ...input, rubric: "Core idea: X." })).toContain("Core idea: X.");
  expect(graderPrompt({ ...input, rubric: null })).not.toContain("author is looking for");
});
