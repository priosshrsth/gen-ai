// Runs the Claude Code CLI non-interactively (your normal `claude` login; no API key needed).
// It runs from an empty temp folder so this repo's CLAUDE.md and settings don't leak into answers.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { appEnv } from "#src/config/app.env";

const cwd = mkdtempSync(join(tmpdir(), "tpwf-teacher-"));

export async function runClaude(
  args: string[],
  { timeoutMs = 300_000 }: { timeoutMs?: number } = {},
): Promise<string> {
  const proc = Bun.spawn([appEnv.CLAUDE_BIN, "-p", ...args], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  // The reason (e.g. the usage limit) may be on stdout while stderr holds only warnings.
  if (code !== 0)
    throw new Error(`claude exited ${code}: ${out.slice(0, 600)} ${err.slice(-600)}`.trim());
  return out;
}

/** Reads a JSON array out of a model's text reply (tolerates a ```json fence). */
export function jsonArray<T>(text: string): T[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error(`no JSON array in: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1)) as T[];
}
