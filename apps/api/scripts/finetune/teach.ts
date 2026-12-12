// Step 2: the teacher. Claude answers each training question with the agent's own tools and system
// prompt; the whole conversation (tool calls, tool results, answer) is saved as a trace.
//
//   bun run finetune:teach [--jobs 3] [--limit 50]
//
// Resumable: traces.jsonl is appended after every question, and questions already in it are
// skipped. Claude reaches the tools through mcp-server.ts (MCP over stdio).
import { appendFile } from "node:fs/promises";
import { join } from "node:path";

import { agentSystemPrompt } from "#src/features/reports/reports.agent";
import { reportTools } from "#src/features/reports/reports.tool";

import { runClaude } from "./claude-cli";
import { OUT_DIR, type Question } from "./paths";

const args = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const JOBS = flag("--jobs", 3);
const LIMIT = flag("--limit", Infinity);

const SERVER = "tpwf";
const PREFIX = `mcp__${SERVER}__`;

/** One message in the OpenAI chat format that Hugging Face chat templates take. */
export type TraceMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string;
      tool_calls?: {
        id: string;
        type: "function";
        function: { name: string; arguments: Record<string, unknown> };
      }[];
    }
  | { role: "tool"; tool_call_id: string; name: string; content: string };

export type Trace = {
  id: string;
  question: string;
  source: Question["source"];
  messages: TraceMessage[]; // without the system prompt: build-dataset.ts adds the agent's
  error?: string;
  seconds: number;
};

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | {
      type: "tool_result";
      tool_use_id: string;
      content: string | { type: string; text?: string }[];
    }
  | { type: string };
type StreamEvent = { type: string; message?: { id?: string; content?: Block[] | string } };

const textOf = (c: string | { type: string; text?: string }[]) =>
  typeof c === "string" ? c : c.map((b) => b.text ?? "").join("");

type Assistant = Extract<TraceMessage, { role: "assistant" }>;

function addAssistantBlocks(target: Assistant, blocks: Block[], names: Map<string, string>) {
  for (const b of blocks) {
    if (b.type === "text" && "text" in b) target.content += b.text;
    if (b.type === "tool_use" && "input" in b) {
      const name = b.name.replace(PREFIX, "");
      names.set(b.id, name);
      (target.tool_calls ??= []).push({
        id: b.id,
        type: "function",
        function: { name, arguments: b.input },
      });
    }
  }
}

function toolResults(blocks: Block[], names: Map<string, string>): TraceMessage[] {
  return blocks.flatMap((b) =>
    b.type === "tool_result" && "tool_use_id" in b
      ? [
          {
            role: "tool" as const,
            tool_call_id: b.tool_use_id,
            name: names.get(b.tool_use_id) ?? "",
            content: textOf(b.content),
          },
        ]
      : [],
  );
}

/** Claude's stream-json events → user / assistant (+tool_calls) / tool messages. */
export function toMessages(question: string, stream: string): TraceMessage[] {
  const messages: TraceMessage[] = [{ role: "user", content: question }];
  const names = new Map<string, string>();
  let current: Assistant | undefined;
  let currentId: string | undefined;
  for (const line of stream.split("\n").filter((l) => l.trim())) {
    const ev = JSON.parse(line) as StreamEvent;
    const blocks = Array.isArray(ev.message?.content) ? ev.message.content : [];
    if (ev.type === "assistant") {
      // One model turn can arrive as several events with the same message id.
      if (!current || ev.message?.id !== currentId) {
        current = { role: "assistant", content: "" };
        currentId = ev.message?.id;
        messages.push(current);
      }
      addAssistantBlocks(current, blocks, names);
    } else if (ev.type === "user") {
      current = undefined;
      messages.push(...toolResults(blocks, names));
    }
  }
  return messages;
}

async function teach(q: Question, mcpConfig: string): Promise<Trace> {
  const started = performance.now();
  const seconds = () => Math.round((performance.now() - started) / 1000);
  try {
    const stream = await runClaude([
      "--model",
      "sonnet",
      "--system-prompt",
      agentSystemPrompt([]),
      "--tools",
      "",
      "--mcp-config",
      mcpConfig,
      "--strict-mcp-config",
      "--allowedTools",
      reportTools.map((t) => `${PREFIX}${t.name}`).join(","),
      "--output-format",
      "stream-json",
      "--verbose",
      "--no-session-persistence",
      "--",
      q.question,
    ]);
    return { ...q, messages: toMessages(q.question, stream), seconds: seconds() };
  } catch (error) {
    return { ...q, messages: [], error: String(error), seconds: seconds() };
  }
}

if (import.meta.main) {
  const questions = (await Bun.file(join(OUT_DIR, "questions.jsonl")).text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Question);
  const tracesPath = join(OUT_DIR, "traces.jsonl");
  const done = new Set(
    (await Bun.file(tracesPath).exists())
      ? (await Bun.file(tracesPath).text())
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Trace)
          .filter((t) => !t.error)
          .map((t) => t.id)
      : [],
  );
  const todo = questions.filter((q) => !done.has(q.id)).slice(0, LIMIT);
  const mcpConfig = join(OUT_DIR, "mcp.json");
  await Bun.write(
    mcpConfig,
    JSON.stringify({
      mcpServers: {
        [SERVER]: {
          command: "bun",
          args: [join(import.meta.dir, "mcp-server.ts")],
          cwd: join(import.meta.dir, "../.."),
        },
      },
    }),
  );
  console.log(`${done.size} already done, ${todo.length} to go, ${JOBS} at a time`);

  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < todo.length) {
      const q = todo[next++];
      if (!q) break;
      const trace = await teach(q, mcpConfig);
      // Append one line as soon as it's done (Bun.write would replace the file).
      await appendFile(tracesPath, `${JSON.stringify(trace)}\n`);
      finished++;
      const calls = trace.messages.flatMap((m) =>
        m.role === "assistant" ? (m.tool_calls ?? []) : [],
      ).length;
      console.log(
        `[${finished}/${todo.length}] ${trace.seconds}s ${trace.error ? "ERROR" : `${calls} tool calls`} | ${q.question.slice(0, 90)}`,
      );
    }
  };
  await Promise.all(Array.from({ length: JOBS }, worker));
}
