// Asks the report agent a question from the terminal, through the same stream the web app gets
// (including the source check).   bun run reports:ask "How much was raised in 2024?"
import { streamReportsChat } from "#src/features/reports/reports-chat.service";
import { chatModelLabel } from "#src/llm/model";
import { sql } from "#src/lib/db";

const question = process.argv.slice(2).join(" ");
if (!question) throw new Error('Usage: bun run reports:ask "your question"');
console.info(`model: ${chatModelLabel}\nQ: ${question}\n`);
const started = Date.now();
const stream = await streamReportsChat({
  messages: [{ id: "q", role: "user", parts: [{ type: "text", text: question }] }],
});
let text = "";
for await (const chunk of stream) {
  if (chunk.type === "tool-input-available")
    console.info(`→ ${chunk.toolName} ${JSON.stringify(chunk.input)}`);
  if (chunk.type === "tool-output-available") text = ""; // keep only the final answer
  if (chunk.type === "text-delta") text += chunk.delta;
  if (chunk.type === "error") console.error("ERROR", chunk.errorText);
}
console.info(`\n${text.trim()}\n\n(${Math.round((Date.now() - started) / 1000)}s)`);
await sql.close();
