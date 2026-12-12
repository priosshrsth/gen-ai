import { z } from "zod";

import { appEnv } from "#src/config/app.env";

// Runs the Claude Code CLI (`claude -p`) once and returns its structured output, validated with
// zod. Uses your normal `claude` login. For one-shot jobs (extraction, fact-checks); the quiz
// grader has its own streaming runner (features/quiz/claude-grader.service.ts).

export type ClaudeJsonOptions<T> = {
  prompt: string;
  schema: z.ZodType<T>;
  model: string; // a `claude --model` alias, e.g. "sonnet"
  timeoutMs: number;
  tools?: string[]; // e.g. ["Read"]; none by default
  maxTurns?: number;
  cwd?: string;
  signal?: AbortSignal;
};

export async function runClaudeJson<T>(opts: ClaudeJsonOptions<T>): Promise<T> {
  // `$schema` is dropped: the CLI's validator rejects zod's draft-2020-12 marker.
  const { $schema: _draft, ...jsonSchema } = z.toJSONSchema(opts.schema);
  const timeout = AbortSignal.timeout(opts.timeoutMs);
  const proc = Bun.spawn(
    [
      appEnv.CLAUDE_BIN,
      "-p",
      "--output-format=json",
      "--no-session-persistence",
      "--strict-mcp-config",
      `--model=${opts.model}`,
      `--max-turns=${opts.maxTurns ?? 4}`,
      `--json-schema=${JSON.stringify(jsonSchema)}`,
      `--tools=${(opts.tools ?? []).join(",")}`,
    ],
    {
      cwd: opts.cwd,
      stdin: new Blob([opts.prompt]), // via stdin: no argv length limits
      stdout: "pipe",
      stderr: "pipe",
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (timeout.aborted) throw new Error(`claude timed out after ${opts.timeoutMs / 1000}s`);
  let result: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    result = JSON.parse(out) as typeof result;
  } catch {
    throw new Error(`claude exited with code ${code} without JSON: ${(err || out).slice(0, 400)}`);
  }
  if (result.is_error) throw new Error(`claude failed: ${result.result ?? "unknown error"}`);
  const parsed = opts.schema.safeParse(result.structured_output);
  if (!parsed.success)
    throw new Error(
      `claude's output didn't match the schema: ${parsed.error.message.slice(0, 400)}`,
    );
  return parsed.data;
}
