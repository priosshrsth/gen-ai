# gen-ai

Bun workspaces monorepo. Layout and lint rules follow `assemblycom/c1-app`.

| App        | Stack                  | Dev URL (portless)           |
| ---------- | ---------------------- | ---------------------------- |
| `apps/api` | Elysia on Bun          | https://api.gen-ai.localhost |
| `apps/web` | Next.js 16 (Turbopack) | https://app.gen-ai.localhost |

```bash
bun install
bun run dev        # both apps in parallel (needs the portless proxy running)
bun run dev:api    # or one at a time
bun run dev:web

bun run check      # bun fmt --check + bun lint (type-aware) + bun check
bun run fix        # bun fmt + bun lint --fix
bun run test
```

## Imports

- **api:** use `#src/*` subpath imports (package.json `imports`), e.g. `import { appConfig } from "#src/config/app.config"`; `#tests/*` for test fakes.
- **web:** use `src/*` (tsconfig `paths`).
- Relative parent imports (`../`) are a lint error.
- web may import API **types** only: `import type { App } from "@gen-ai/api/app-type"`.

## API layout (`apps/api/src`)

```
main.ts, plugins/       app wiring: Elysia instance, CORS, error → HTTP mapping
features/<name>/        one slice per topic, everything for it in one folder:
                          <name>.service.ts   logic, plain functions (no Elysia)
                          <name>.routes.ts    HTTP routing + validation, with <name>.schema.ts
                          <name>.agent.ts     createAgent: prompt, tools, checkpointer, with <name>.context.ts
                          <name>.tool.ts      LangChain tool: thin adapter over <name>.service.ts
                        each file is optional (weather has a service + tool, no routes yet)
llm/                    shared: model.ts picks the chat model + provider tools (DEFAULT_LLM); providers/
lib/, config/           generic helpers; validated env (app.env.ts) and constants (app.config.ts)
```

- Top-level folders are only for things shared across features (`llm`, `config`, `plugins`, `lib`).
  If a multi-agent setup appears (a supervisor routing to sub-agents), put it in its own feature,
  e.g. `features/assistant/agents/*`, not a global `agents/` folder.
- A **tool** is to an agent what a **route** is to HTTP: both validate input, call a feature's `*.service.ts`,
  and shape the result for their caller. So `get_weather` and a future `weather.routes.ts` share one function.
  Any agent can import any feature's tool (`#src/features/weather/weather.tool`).
- Enforced by `eslint.config.js`: `*.agent.ts` / `*.tool.ts` may import services but not routes, HTTP schemas or
  Elysia; `*.service.ts` must not import Elysia; `import/no-cycle` catches a service importing an agent back.
- A tool types only the slice of agent context it reads (e.g. `WeatherToolContext`), so any agent can use it.
- Provider-side tools (e.g. Gemini's `googleSearch`) come from `llm/model.ts` as `providerTools` and go in
  `createAgent({ tools })` — never pre-bind tools on the model (`createAgent` throws `MultipleToolsBoundError`).
- Tests sit next to the code (`*.test.ts`). Test-only fakes live in `apps/api/tests/fakes` (`#tests/*`);
  `tests/setup.ts` is preloaded (`apps/api/bunfig.toml`) and swaps the LLM for a scripted fake, so tests never call Ollama.

## Config

- `tsconfig.base.json`: shared compiler options. Each app extends it, and the root `tsconfig.json` references both apps (`bun check` checks them like `tsc -b`).
- `eslint.config.js`: read by `bun lint` and editors.
- `bunfig.toml`: install hoisting and `bun fmt` width.

## Database

CedarDB (Postgres-compatible) from `~/workspace/docker-dev`: `docker compose --profile cedardb up -d cedardb`.
The API reads `DATABASE_URL` (required, no default; set it in `apps/api/.env.local`, e.g.
`postgres://<user>:<password>@localhost:5433/gen_ai` for docker-dev's CedarDB) through
`apps/api/src/lib/db.ts` (`Bun.sql`). `bun run db:setup` creates the database and tables; the API also creates
tables and syncs quiz questions on start, and keeps serving chat if the database is down.

## Learning check-ins (quiz)

`/quiz` in the web app: knowledge check-ins with autosaved answers. Claude reviews them and leaves per-answer
feedback and next steps.

- Questions live in code: `apps/api/src/features/quiz/questions/NNN-<slug>.ts`, listed in `questions/index.ts`.
  Never rename or reuse a question id (answers and feedback reference it); delete a question to retire it.
  An optional `rubric` (never shown to the learner) tells the live grader what counts as correct, so checks stay
  consistent on questions with more than one fair reading.
- `apps/api`: `bun run quiz:report [quiz] [--unreviewed]` prints answers as markdown;
  `bun run quiz:feedback review.json` imports a review (format in `scripts/quiz-feedback.ts`).
- **Check now** (per answer) grades it live: `POST /quiz/answers/:id/check` streams Server-Sent Events.
  It runs `claude -p --json-schema …` (`claude-grader.service.ts`, read-only tools in the repo root), which
  returns a verdict, notes and a follow-up, all streamed as Claude writes them. The verdict and notes are saved
  like a terminal review. Needs a logged-in `claude` CLI (`CLAUDE_BIN`), not Ollama. (It used to have Qwen
  orchestrate and write the follow-up; Qwen invented tools in it, so Claude writes everything now.)
- Response types are shared with the web app through `@gen-ai/api/quiz-types` (type imports only).

## Local model servers (llama-swap)

The GPU models below aren't kept running. **llama-swap** (user service `llama-swap`, config in
`~/workspace/linux-config/llama-swap/config.yaml`, `http://127.0.0.1:9292` = `https://ai.localhost`) starts a
model's server on the first request that names it, stops it after its idle `ttl`, and runs one at a time so they
fit the 10 GB card. It's the same idea as Ollama's `keep_alive`, for servers Ollama can't run (vLLM, PyTorch).
`curl localhost:9292/running` shows what's loaded; `journalctl --user -u llama-swap -f` shows the logs.

## Text → Speech (`/tts`)

Speech with [VelvetVoice](https://github.com/ysharma3501/VelvetVoice), served from `~/workspace/ai/velvetvoice-api`
(FastAPI, ~0.7 GB VRAM; it starts in ~3 s). The API reaches it through llama-swap at `TTS_BASE_URL`
(default `http://127.0.0.1:9292/upstream/velvetvoice`) and passes the audio through as a stream.

- **Play while generating**: `POST /tts/speech` with `stream: true` returns raw 16-bit 24 kHz PCM while the model is
  still speaking. `<audio>` can't play an open-ended raw stream, so `audio.ts`'s `StreamPlayer` schedules each chunk
  on the Web Audio API right after the previous one. Without streaming it's one finished mp3 (48 kHz) for `<audio>`.
- **Your voices**: clone from a 3–30 s clip (upload or mic) or create one from a description plus gender, emotion,
  pitch and speed. The browser converts recordings (webm) and uploads to WAV first (`toWav`), since the server only
  reads WAV/FLAC/OGG/MP3. Voices are saved on the TTS server and used by name.
- **Normalize symbols** first rewrites math, dates and symbols as words (`≤` → "less than or equal to") with the
  model's small GGUF normalizer, and the take shows what was actually spoken.
- Types shared with the web app: `@gen-ai/api/tts-types`.

## Report analyst (TPWF annual reports)

`/reports` in the web app: questions about the Texas Parks and Wildlife Foundation's annual reports
(2012, 2014–2025; [tpwf.org/publications](https://www.tpwf.org/publications/)), e.g. "how much was
raised and spent 2019–2025?" or "what has the impact been on the Gulf Coast?". Code:
`apps/api/src/features/reports`, data: `data/tpwf/` (PDFs, `reports.json`, `extracted/`).

**Accuracy is the design goal.** Wrong numbers are worse than no answer, so:

- **Numbers come from SQL, not the model.** The financial statements are extracted once with Claude,
  checked line by line against their printed totals (`reports:validate`), and loaded as rows.
  `get_financials` returns every total and percentage already computed.
- **Exact filters.** Regions (TPWD's 7 travel regions + statewide) and fields are fixed lists
  (`reports.taxonomy.ts`); statement program lines get a field only where the reports make it
  certain (`PROGRAM_LINE_AREAS`). The statements are org-wide: no money by region exists, and
  answers say so. Amounts per region/project are "amounts the reports mention", with their quote.
- **Every answer is checked before it's shown** (`reports-chat.service.ts`). The answer is held
  back while the agent works, then:
  1. **Fact-check** (`fact-check.service.ts`): Claude Sonnet (`claude -p`) checks each claim
     against this turn's tool results (wrong scope or total, wrong region, others' money as TPWF's,
     reports that disagree, dropped caveats) and returns the answer corrected.
  2. **Number check** (`verify-answer.ts`, code, not a model): every number must appear in the tool
     results (allowing for rounding), every citation must be a page a tool returned, and known-false
     claims ("audited") are rejected.
  3. A note under the answer says what was checked; anything unverified is listed as ⚠️. If Claude
     can't be reached, the local model fixes flagged numbers and the note says the statements were
     not independently checked.
- **Whose money:** each stated amount is labelled TPWF's, others', or combined
  (`reports:classify`), so e.g. $800M of Deepwater Horizon settlement funds isn't presented as
  TPWF's. `find_figures` also returns similar figures from other reports, so answers can say when
  reports disagree (Powderhorn: "about 16,000 acres" in 2019, "about 15,000" in 2021).
- **Caveats travel with the data:** unaudited statements, restated years (both figures), missing
  years (no 2013 report; 2013 comes from the 2014 report's comparison column), approximate and
  multi-year figures.

Tools (`reports.tool.ts`): `get_financials`, `find_figures` (stated amounts and impact counts,
semantic + filters), `search_reports` (passages, semantic + filters), `report_coverage`.
Vectors: Ollama `qwen3-embedding:0.6b` (1024-dim) in CedarDB's built-in `vector` type (no
extension, no index; an exact scan over ~400 passages takes milliseconds). Changing the embedding
model means re-running the ingest.

```bash
cd apps/api
bun run reports:extract [years…]   # PDFs → data/tpwf/extracted/<year>.json (Claude, once; skips done years)
bun run reports:classify           # label whose money each figure is (Claude; skips labelled ones)
bun run reports:validate           # statements add up? lists restatements between reports
bun run reports:ingest             # → CedarDB (needs Ollama for embeddings)
bun run reports:ask "question"     # the agent from the terminal, with the source check
```

The PDFs are not in the repository (they are TPWF's documents): `bun run reports:download` (in `apps/api`)
fetches them from the URLs in `data/tpwf/reports.json` into `data/tpwf/pdf/`.

Adding a year: put the PDF in `data/tpwf/pdf/`, add it to `reports.json`, then extract, classify, validate
(fix the JSON by hand if a total doesn't add up), add any new program label to
`PROGRAM_LINE_AREAS`, and ingest.
