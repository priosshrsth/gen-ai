import { Elysia, t } from "elysia";
import { join } from "node:path";

import { ChatHttpSchema } from "#src/features/chat/chat.schema";
import { uiMessageStreamResponse } from "#src/lib/ui-message-stream-response";
import { streamReportsChat } from "./reports-chat.service";

// The report PDFs: data/tpwf/pdf/<file>, listed in data/tpwf/reports.json.
const DATA_DIR = join(import.meta.dir, "../../../../../data/tpwf");

async function reportPdf(year: number): Promise<Response> {
  const list = (await Bun.file(join(DATA_DIR, "reports.json")).json()) as {
    year: number;
    file: string;
  }[];
  const entry = list.find((r) => r.year === year);
  // Only files the list names, never a path from the request.
  const file = entry && Bun.file(join(DATA_DIR, "pdf", entry.file.replace(/^.*[/\\]/, "")));
  if (!file || !(await file.exists()))
    return new Response("No report for that year", { status: 404 });
  return new Response(file, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="tpwf-annual-report-${year}.pdf"`,
      "cache-control": "public, max-age=86400",
    },
  });
}

export const ReportsRoutes = new Elysia({ name: "reports.routes", prefix: "/reports" })
  // Same request shape as /chat (useChat's body), answered by the report agent.
  .post("/chat", ChatHttpSchema.stream, async ({ body, request }) =>
    uiMessageStreamResponse(
      await streamReportsChat({ messages: body.messages, signal: request.signal }),
    ),
  )
  // Citations link here: /reports/pdf/2025#page=11 (PDF page numbers, as the citations use).
  .get("/pdf/:year", { params: t.Object({ year: t.Numeric() }) }, ({ params }) =>
    reportPdf(params.year),
  );
