import z from "zod";

import { appConfig } from "#src/config/app.config";
import { appEnv } from "#src/config/app.env";

import type { Verdict } from "./quiz.types";

// Grades one answer with the Claude Code CLI (`claude -p`), streaming the notes and the follow-up
// as Claude writes them. quiz-grade.service.ts saves the result.
//
// How the streaming works: `--json-schema` makes Claude answer by calling a `StructuredOutput`
// tool, and `--include-partial-messages` streams that call's JSON arguments as `input_json_delta`
// chunks: `{"verdict": "par` … `tial", "notes": "Correct but` … So we read the half-finished
// JSON and pass on whatever new text has appeared in "notes".

export type GradeInput = {
  prompt: string;
  refs: string[];
  answer: string; // answerSnapshot(): choice, text, or "(no idea)"
  confidence: string | null;
  rubric: string | null; // the question author's grading guidance
};

export type Grade = { verdict: Verdict; notes: string; followUp: string };

export type GradeProgress =
  | { type: "status"; message: string }
  | { type: "verdict"; verdict: Verdict }
  | { type: "notes"; delta: string }
  | { type: "coach"; delta: string }; // the follow-up, streamed after the notes

const Grade = z.object({
  verdict: z.enum(["solid", "partial", "gap"]),
  notes: z.string().min(1),
  followUp: z.string().min(1),
});

// Property order matters: verdict first, so the UI can show it before the notes finish, and the
// follow-up last, so it streams after them.
// `$schema` dropped: the CLI's validator rejects zod's draft-2020-12 marker.
const { $schema: _draft, ...gradeSchema } = z.toJSONSchema(Grade);
const GRADE_SCHEMA = JSON.stringify(gradeSchema);

const REPO_ROOT = new URL("../../../../../", import.meta.url).pathname;

export function graderPrompt(input: GradeInput): string {
  const refs = input.refs.length
    ? `\nThe question is about these files in the repo (paths from the current directory). Read them before grading, and point at specific lines where it helps:\n${input.refs.map((r) => `- ${r}`).join("\n")}\n`
    : "";
  return `You are grading one answer in a learning check-in. The learner is a developer learning local LLMs, LangChain agents and tools, by building the app in this repo. They answered without looking anything up.

Question:
${input.prompt}
${refs}
${input.rubric ? `\nWhat the question's author is looking for. Follow this over your own view of what matters:\n${input.rubric}\n` : ""}
Their answer${input.confidence ? ` (confidence: ${input.confidence})` : ""}:
${input.answer}

Grade the understanding, not the wording. They write informally and in their own terms, so read the answer charitably: take the most sensible meaning, not the most literal one. A correct analogy or reframing counts as correct, even if it's phrased differently from the docs or the code comments. Before calling a claim wrong, check whether it's true under that reasonable reading; if it is, don't push back on its framing.

Give a verdict:
- solid: the core idea is right. Missing nuance, extra detail you'd add, or loose wording don't lower it.
- partial: part of the core idea is right, but some of it is actually wrong, or an essential piece is missing.
- gap: the core idea is wrong, or the answer is empty or "no idea".
The verdict must match your notes: choose partial or gap only if your notes name something in the answer that is wrong under the reasonable reading, or an essential piece that's missing. If everything you'd write is "you're right" plus additions, the verdict is solid.

Then notes, in markdown, 2-6 short sentences or bullets, addressed to the learner as "you": first what's right, then what's wrong (with why), then useful things to add, labelled as additions rather than mistakes. Don't present a point they already made as a correction. End with the one idea to take away. If they said "no idea", teach the core idea briefly. No preamble, no score, don't restate the question.

Then followUp: ONE next step for the learner, at most two sentences: a question to think about, or a small thing to try in their code, that builds on what was missing. If the verdict is solid, suggest the next step deeper. Don't repeat the notes. Only name commands, flags, APIs or tools you are sure exist (check the repo when it's about their code); if you're unsure, suggest something to try with code they already have instead.`;
}

/** Runs the CLI and yields progress; returns the final grade. Throws if Claude fails. */
export async function* gradeWithClaude(
  input: GradeInput,
  signal?: AbortSignal,
): AsyncGenerator<GradeProgress, Grade> {
  const timeout = AbortSignal.timeout(appConfig.quizGrader.timeoutMs);
  const proc = Bun.spawn(
    [
      appEnv.CLAUDE_BIN,
      "-p",
      "--output-format=stream-json",
      "--verbose", // required by stream-json in print mode
      "--include-partial-messages",
      "--no-session-persistence", // don't litter `claude --resume` with grading sessions
      "--strict-mcp-config", // no MCP servers: faster start, nothing to call out to
      `--model=${appConfig.quizGrader.model}`,
      `--max-turns=${appConfig.quizGrader.maxTurns}`,
      `--json-schema=${GRADE_SCHEMA}`,
      // Read-only tools, and only when there's code to look at. Anything else is denied in -p mode.
      `--tools=${input.refs.length ? "Read,Grep,Glob" : ""}`,
    ],
    {
      cwd: REPO_ROOT,
      stdin: new Blob([graderPrompt(input)]), // prompt via stdin: no argv length/quoting limits
      stdout: "pipe",
      stderr: "pipe",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    },
  );

  let grade: Grade | null = null;
  try {
    grade = yield* readClaudeStream(lines(proc.stdout));
  } finally {
    if (proc.exitCode === null) proc.kill();
  }
  const code = await proc.exited;
  if (grade) return grade;
  if (timeout.aborted) throw new Error("Claude took too long to grade the answer");
  const stderr = (await new Response(proc.stderr).text()).trim().slice(0, 500);
  throw new Error(`claude exited with code ${code} without a grade${stderr ? `: ${stderr}` : ""}`);
}

async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const bytes of stream) {
    buffer += decoder.decode(bytes, { stream: true }); // stream: a multi-byte char can span chunks
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    yield* parts.filter(Boolean);
  }
  if (buffer.trim()) yield buffer;
}

// The slice of `claude -p --output-format=stream-json` we read. Each line is one of these.
type StreamLine =
  | {
      type: "stream_event";
      event:
        | {
            type: "content_block_start";
            index: number;
            content_block: { type: string; name?: string };
          }
        | {
            type: "content_block_delta";
            index: number;
            delta: { type: string; partial_json?: string };
          }
        | { type: string };
    }
  | { type: "result"; is_error: boolean; result?: string; structured_output?: unknown }
  | { type: string };

const TOOL_STATUS: Record<string, string> = {
  Read: "Claude is reading your code…",
  Grep: "Claude is searching your code…",
  Glob: "Claude is looking for files…",
};

/** Turns CLI output lines into progress events and the final grade (null if there was none). */
export async function* readClaudeStream(
  input: AsyncIterable<string>,
): AsyncGenerator<GradeProgress, Grade | null> {
  const output = new StructuredOutputReader();
  for await (const line of input) {
    let msg: StreamLine;
    try {
      msg = JSON.parse(line) as StreamLine;
    } catch {
      continue; // not JSON (e.g. a stray log line)
    }
    if (msg.type === "result" && "is_error" in msg) {
      if (msg.is_error) throw new Error(`Claude failed: ${msg.result ?? "unknown error"}`);
      const parsed = Grade.safeParse(msg.structured_output);
      if (!parsed.success) throw new Error("Claude's grade didn't match the schema");
      yield* output.finish(parsed.data);
      return parsed.data;
    }
    if (msg.type === "stream_event" && "event" in msg) yield* output.read(msg.event);
  }
  return null;
}

type StreamEvent = Extract<StreamLine, { type: "stream_event" }>["event"];

/** Follows the StructuredOutput tool call through the stream and emits what's new in it. */
class StructuredOutputReader {
  private block: number | null = null; // index of the StructuredOutput content block
  private json = ""; // its arguments so far
  private sentNotes = "";
  private sentFollowUp = "";
  private sentVerdict = false;

  *read(ev: StreamEvent): Generator<GradeProgress> {
    if (ev.type === "content_block_start" && "content_block" in ev) {
      const { type, name } = ev.content_block;
      if (type !== "tool_use" || !name) return;
      if (name === "StructuredOutput") {
        this.block = ev.index;
        this.json = "";
        this.sentNotes = "";
        this.sentFollowUp = "";
        yield { type: "status", message: "Claude is writing feedback…" };
      } else {
        const message = TOOL_STATUS[name];
        if (message) yield { type: "status", message };
      }
    } else if (ev.type === "content_block_delta" && "delta" in ev && ev.index === this.block) {
      this.json += ev.delta.partial_json ?? "";
      yield* this.progress();
    }
  }

  private *progress(): Generator<GradeProgress> {
    if (!this.sentVerdict) {
      const verdict = partialJsonString(this.json, "verdict");
      const parsed = verdict?.complete ? Grade.shape.verdict.safeParse(verdict.text) : null;
      if (parsed?.success) {
        this.sentVerdict = true;
        yield { type: "verdict", verdict: parsed.data };
      }
    }
    const notes = partialJsonString(this.json, "notes");
    if (notes && notes.text.length > this.sentNotes.length) {
      yield { type: "notes", delta: notes.text.slice(this.sentNotes.length) };
      this.sentNotes = notes.text;
    }
    const followUp = partialJsonString(this.json, "followUp");
    if (followUp && followUp.text.length > this.sentFollowUp.length) {
      yield { type: "coach", delta: followUp.text.slice(this.sentFollowUp.length) };
      this.sentFollowUp = followUp.text;
    }
  }

  /** Emits any text the deltas didn't cover (normally none). */
  *finish({ notes, followUp }: Grade): Generator<GradeProgress> {
    if (notes.startsWith(this.sentNotes) && notes.length > this.sentNotes.length)
      yield { type: "notes", delta: notes.slice(this.sentNotes.length) };
    if (followUp.startsWith(this.sentFollowUp) && followUp.length > this.sentFollowUp.length)
      yield { type: "coach", delta: followUp.slice(this.sentFollowUp.length) };
  }
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" };

/**
 * Reads the string value of `key` from JSON that may be cut off anywhere, e.g.
 * `{"notes": "Line one\nLi` → { text: "Line one\nLi", complete: false }.
 * Stops before an escape sequence that isn't finished yet, so the text only ever grows.
 */
export function partialJsonString(
  json: string,
  key: string,
): { text: string; complete: boolean } | null {
  const start = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!start) return null;
  let text = "";
  for (let i = start.index + start[0].length; i < json.length; i++) {
    const c = json.charAt(i);
    if (c === '"') return { text, complete: true };
    if (c !== "\\") {
      text += c;
      continue;
    }
    const next = json[i + 1];
    if (next === undefined) break;
    if (next === "u") {
      const hex = json.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      text += String.fromCharCode(parseInt(hex, 16));
      i += 5;
    } else {
      text += ESCAPES[next] ?? next; // \" \\ \/ map to themselves
      i += 1;
    }
  }
  return { text, complete: false };
}
