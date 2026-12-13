# Training data and fine-tune: to-do

Work through the tasks in order. Tick each box when it's done and verified, and add one line under it
saying what you found (counts, files). **Stop and ask the owner** wherever a task says so.

## Rules

- Run commands from `apps/api`. Use Bun (`bun run …`), uv for Python. Never read `.env` files: the
  scripts load them themselves.
- The app must never state anything the PDFs don't support. When unsure whether a review flag is
  real, open the page and check; don't guess.
- Check a page with `bun run reports:pdf-find <year> "<text>"`, or read `data/tpwf/docling/*.md`,
  which keeps table columns (raw PDF text flattens them).
- Commit when a task says so, with a plain message, no AI co-author or "generated with" lines.
  Don't push, delete the repository's history, or touch anything outside this repository.
- Don't change `src/` (the app) unless a task says so. Training-data code is in `scripts/finetune/`.
- Before finishing a code change: `bun fmt scripts`, `bun check`, `bunx eslint scripts/finetune`,
  `bun test` must pass.

## Background

- `data/tpwf/finetune/traces.jsonl`: 749 questions answered by a teacher model with the app's tools.
- `bun run finetune:dataset` keeps the answers that pass the automatic checks (numbers, citations,
  every exact figure printed on its cited PDF page), writes them all to `checked.jsonl`, and drops
  those a review marked "wrong". Output: `train.jsonl`, `val.jsonl`, `rejected.jsonl`, `review.md`.
- `bun run finetune:pdf-review` has a model read each answer next to the PDF pages it cites and list
  unsupported statements as `wrong` or `minor` (only `wrong` drops an answer). Results go to
  `pdf-review.jsonl`; it skips answers already reviewed with the current prompt version.
  `--via opencode:<model>` picks the reviewer, `--only id,id` and `--out file` try it on a few.
- Reviewer test on 10 answers whose truth is known (free model `opencode/deepseek-v4.1-flash-free`):
  it caught 4 of 5 known errors and a real error Sonnet missed, and misread one table (it took
  2013's $2,077,524 investment income for special-event income) because the raw text loses columns.

## Tasks

- [ ] **1. Give the reviewer Docling's page text.**
  Write `scripts/reports/docling/pages.py` (run with `uv run --project scripts/reports/docling`)
  that converts each PDF in `data/tpwf/pdf/` once (`do_ocr=False`) and writes each page's Markdown
  with `doc.export_to_markdown(page_no=N)` to `data/tpwf/docling/<year>/p<N>.md`. The year is in
  `data/tpwf/reports.json` (match by file name). Add a `reports:docling-pages` script to
  `package.json`. Then in `scripts/finetune/pdf-review.ts`, `pagesText()` should use that file
  when it exists and fall back to the raw text. Bump `VERSION`. Check: the 2014 report's page 8
  shows `Investment Income | 778,691 | 2,077,524`. Commit.

- [ ] **2. Test the reviewer on the 10 known answers.**
  ```
  bun run finetune:pdf-review --jobs 5 --via opencode:opencode/deepseek-v4.1-flash-free \
    --out /tmp/rv-test.jsonl --only fin-2013-4,fig-831-1,reg-panhandle_plains-fisheries_water,reg-big_bend_country-land_habitat,reg-big_bend_country-fisheries_water,fin-2013-5,fin-2017-5,fin-2023-3,reg-gulf_coast-game_wardens,reg-hill_country-outdoor_education
  ```
  Expected: `wrong` on the first five (2013 revenue split leaves out $69,634 other income; oyster
  reef restoration cited to a page without it; pronghorn work tied to the Keeping it Wild campaign
  without support; Devils River South Unit details), `wrong` on reg-hill_country-outdoor_education
  (Honey Creek SNA isn't on the 2020 page), nothing `wrong` on the other four. Report the score.
  If it misses two or more known errors, or flags two or more clean ones, **stop and ask** (we'd
  try `deepseek/deepseek-v4-pro`, which costs a little).

- [ ] **3. Review every answer.**
  `bun run finetune:pdf-review --jobs 5 --via opencode:opencode/deepseek-v4.1-flash-free`
  (about 680 answers). Rerun the same command until no errors remain (it resumes). If a free model
  is rate-limited, wait and rerun; don't switch to a paid model without asking.

- [ ] **4. Spot-check the flags.**
  Pick 15 answers marked `wrong` at random and check each against its page. Report how many flags
  were real. If more than 4 are false, **stop and ask**, with examples.

- [ ] **5. Rebuild the dataset.** `bun run finetune:dataset`. Report kept / train / val / rejected
  and the main rejection reasons. Commit `apps/api/scripts` changes and the data files
  (`data/tpwf/finetune/*.jsonl` except `mcp.json`, plus `review.md`).

- [ ] **6. Fine-tune on vast.ai. Stop and ask before each step that costs money or touches keys.**
  The owner sets the API key themselves (`vastai set api-key …`); never ask for it or print it.
  1. **Ask** before creating an SSH key: make one only for this job in `data/tpwf/finetune/.ssh/`
     (git-ignore it), add its public half with `vastai create ssh-key`.
  2. Search offers: 1× H100 SXM 80GB (or RTX PRO 6000 WS 96GB), on-demand only, ≥150 GB disk,
     ≥500 Mbps, reliability ≥0.98, CUDA ≥12.8. **Ask** with card, $/h and estimated total
     before renting.
  3. Follow `scripts/finetune/README.md`: upload `train.jsonl`, `val.jsonl` and `gpu/`, run
     `check_format.py`, a 10-minute trial, then `train.py`, `merge.py`, and the GGUF conversion.
     Load the GGUF with llama.cpp on the instance and ask it one question before downloading.
  4. Download `tpwf-9b-Q4_K_M.gguf` and `out/best/` to `models/tpwf-9b/` (git-ignore `models/`).
  5. Destroy the instance, remove the SSH key from vast.ai and delete it locally. Confirm with
     `vastai show instances` that nothing is left running. Do this even if a step failed.
  6. `ollama create tpwf-9b` from the GGUF (README), then compare with the current model:
     `LOCAL_LLM=tpwf-9b bun run reports:eval --suite all --agent-only` and the same without
     `LOCAL_LLM`. Report both scores. Don't change the app's default model; the owner decides.
