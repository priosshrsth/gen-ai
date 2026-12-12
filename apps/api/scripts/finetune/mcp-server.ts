// The agent's report tools as an MCP server (stdio), so `claude -p` can answer questions with
// exactly the tools the local model has: same names, descriptions, input schemas and output text.
// teach.ts starts it through --mcp-config. Minimal JSON-RPC: initialize, tools/list, tools/call.
//
// stdout carries the protocol only: anything else must go to stderr.
import { z } from "zod";

import { reportTools } from "#src/features/reports/reports.tool";

type Request = {
  jsonrpc: "2.0";
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
};

const tools = new Map<string, (typeof reportTools)[number]>(reportTools.map((t) => [t.name, t]));

/** A tool's input schema as JSON Schema (the same one LangChain sends to Ollama). */
export function inputSchema(name: string): Record<string, unknown> {
  const t = tools.get(name);
  if (!t) throw new Error(`no tool ${name}`);
  const { $schema: _drop, ...schema } = z.toJSONSchema(t.schema as z.ZodType, { io: "input" });
  return schema;
}

async function handle(req: Request): Promise<unknown> {
  switch (req.method) {
    case "initialize":
      return {
        protocolVersion: req.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "tpwf-reports", version: "1.0.0" },
      };
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: reportTools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: inputSchema(t.name),
        })),
      };
    case "tools/call": {
      const name = typeof req.params?.name === "string" ? req.params.name : "";
      const t = tools.get(name);
      if (!t) return { content: [{ type: "text", text: `Unknown tool ${name}` }], isError: true };
      // Each tool validates its own arguments with its zod schema.
      const invoke = t.invoke.bind(t) as (input: unknown) => Promise<unknown>;
      const out = await invoke(req.params?.arguments ?? {});
      return {
        content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }],
      };
    }
    default:
      throw Object.assign(new Error(`Method not found: ${req.method}`), { code: -32601 });
  }
}

function send(msg: unknown) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

if (import.meta.main) {
  let buffer = "";
  const pending = new Set<Promise<void>>();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const req = JSON.parse(line) as Request;
      if (req.id === undefined) continue; // a notification: no reply
      const p = handle(req).then(
        (result) => send({ jsonrpc: "2.0", id: req.id, result }),
        (error: Error & { code?: number }) =>
          send({
            jsonrpc: "2.0",
            id: req.id,
            error: { code: error.code ?? -32603, message: error.message },
          }),
      );
      pending.add(p);
      void p.finally(() => pending.delete(p));
    }
  });
  process.stdin.on("end", () => void Promise.all(pending).then(() => process.exit(0)));
}
