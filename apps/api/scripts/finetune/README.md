# Fine-tuning the local reports model

Teaches `qwen3.5:9b` to answer report questions the way Claude does with the same tools: which tools
to call, citations, caveats, saying what the reports don't cover. Claude answers training questions
through the agent's own tools; only answers that pass every check are kept; a LoRA adapter is
trained on a rented GPU; the merged model goes back into Ollama as a separate model.

Files land in `data/tpwf/finetune/`. The 80 eval questions (`scripts/reports/eval.golden.ts`) are
held out, so `bun run reports:eval` stays a fair test.

## Part A: data (this machine: needs CedarDB, Ollama not needed)

Run from `apps/api`. The scripts reach CedarDB and the `claude` CLI, so run them outside the sandbox.

```bash
bun run finetune:questions --figures 400   # → questions.jsonl (~650: Claude writes 2 per figure + templates + traps)
bun run finetune:teach --jobs 4            # → traces.jsonl (~1.5 h; appends per question, safe to stop and rerun)
bun run finetune:dataset                   # → train.jsonl, val.jsonl, rejected.jsonl, review.md
```

- `teach` runs `claude -p --model sonnet` with the agent's system prompt and **only** the report tools
  (served by `mcp-server.ts`), from an empty folder so this repo's CLAUDE.md doesn't leak in.
- `dataset` applies the app's own repairs and checks (`fixCitations`, number/citation/caveat checks)
  and drops any answer with a problem. Reasons are in `rejected.jsonl`.
- **Read `review.md` (30 sampled answers) against the PDFs before training.** The model will copy
  whatever the teacher does, mistakes included.

## Part B: training (vast.ai)

**Instance:** a PyTorch image with CUDA 12.8+ (needed for Blackwell cards such as the RTX PRO 6000),
**≥ 48 GB VRAM, 150 GB disk**, SSH. Base model: `Qwen/Qwen3.5-9B` (the post-trained model Ollama's
`qwen3.5:9b` comes from, not `-Base`).

```bash
# from this machine
scp -P <port> scripts/finetune/gpu/*.py scripts/finetune/gpu/requirements.txt \
    ../../data/tpwf/finetune/{train,val}.jsonl root@<host>:/workspace/

# on the instance
cd /workspace
pip install -U -r requirements.txt
python check_format.py --base Qwen/Qwen3.5-9B --data train.jsonl      # read the output (below)
python train.py --base Qwen/Qwen3.5-9B --train train.jsonl --val val.jsonl --out out --max-len 12288
python merge.py --base Qwen/Qwen3.5-9B --adapter out/best --out merged

git clone --depth 1 https://github.com/ggml-org/llama.cpp
pip install -r llama.cpp/requirements.txt
cmake -S llama.cpp -B llama.cpp/build -DGGML_CUDA=OFF && cmake --build llama.cpp/build -j --target llama-quantize
python llama.cpp/convert_hf_to_gguf.py merged --outtype f16 --outfile tpwf-9b-f16.gguf
llama.cpp/build/bin/llama-quantize tpwf-9b-f16.gguf tpwf-9b-Q4_K_M.gguf Q4_K_M
```

Qwen3.5-9B is a vision-language checkpoint; training and merging use its text model only
(`train.py` stops if any text weight fails to load). So `merged/` is a text-only model. Not yet
tried: whether `convert_hf_to_gguf.py` accepts that architecture. If it refuses, check its
supported-model list for Qwen3.5 and convert from the base repo layout instead; ask before
working around it.

Then copy back `tpwf-9b-Q4_K_M.gguf` (~6 GB) and `out/best/` (the adapter, ~100–200 MB, to re-merge
later) with `scp`, and **destroy the instance**.

**`check_format.py`**: prints one conversation as the model sees it, with each trained span marked.
Check that tool calls use Qwen3.5's own format (`<tool_call><function=…><parameter=…>`), tool
results sit outside the trained spans, and each span starts with the empty `<think></think>` (the app
runs with thinking off) and ends with `<|im_end|>`. It also prints token lengths.

**How examples are built** (`common.py`): every assistant turn is its own example: the conversation up
to that turn, rendered with the model's chat template (tools included), loss on that turn only.
That matches inference, where each turn is generated after a prompt ending there.

**Time:** ~650 questions → ~1,000 examples of ~4–5K tokens → ~5M tokens per epoch. With 3 epochs,
LoRA in bf16 on a 96 GB card: roughly **1–3 hours** of training (a short trial run shows the real
speed: `--epochs 0.05`). Merge + GGUF: ~20–30 min. Use `--epochs 2` to save time; the best epoch by
validation loss is kept either way.

## Part C: back into Ollama (this machine)

```bash
ollama show qwen3.5:9b --modelfile > Modelfile.tpwf
# edit: replace the FROM line with  FROM /path/to/tpwf-9b-Q4_K_M.gguf
# keep everything else (TEMPLATE / RENDERER / PARSER lines carry tool calling)
ollama create tpwf-9b -f Modelfile.tpwf

LOCAL_LLM=tpwf-9b bun run reports:eval --agent-only
bun run reports:eval-compare <plain qwen3.5:9b run>.json <tpwf-9b run>.json
```

`qwen3.5:9b` is untouched; unset `LOCAL_LLM` to switch back. If the fine-tuned model makes no tool
calls in the eval, the template in the Modelfile doesn't match training: check Part B's format output.

## Known limits

- The fine-tune lowers how often the model fills gaps from memory; it can't rule it out. The
  checks in the app (number, citation, cite-check, fact-check) still run on every answer.
- Retrain after changing tools, tool output format or the system prompt: the traces record them.
