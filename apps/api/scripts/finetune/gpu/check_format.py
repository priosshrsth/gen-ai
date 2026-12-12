"""Run before training: shows exactly what the model will be trained on.

    python check_format.py --base Qwen/Qwen3.5-9B --data train.jsonl

Prints one rendered example with the trained span marked, plus token-length stats. Check that:
- tool calls look like the template's own format (for Qwen: <tool_call>{"name": ..., "arguments": ...}</tool_call>),
- tool results are NOT inside the trained span,
- the trained span ends with <|im_end|>.
Needs only the tokenizer (no GPU).
"""

import argparse
import statistics

from transformers import AutoTokenizer

from common import examples_from, load_jsonl

p = argparse.ArgumentParser()
p.add_argument("--base", required=True)
p.add_argument("--data", default="train.jsonl")
p.add_argument("--max-len", type=int, default=8192)
p.add_argument("--row", type=int, default=0)
args = p.parse_args()

tok = AutoTokenizer.from_pretrained(args.base)
rows = load_jsonl(args.data)

row = rows[args.row]
for ids, labels, span in examples_from(row, tok, 10**9):
    text = tok.decode(ids)
    print("=" * 100)
    print(text[: len(text) - len(span)][-3000:], end="")
    print("\n>>>>>>>>>> TRAINED SPAN >>>>>>>>>>")
    print(span)
    print("<<<<<<<<<< END TRAINED SPAN <<<<<<<<<<")
    trained = tok.decode([t for t in labels if t != -100])
    assert trained.strip() == span.strip(), "label mask doesn't match the assistant span"

lengths, skipped, total = [], 0, 0
for r in rows:
    for m in r["messages"]:
        total += m["role"] == "assistant"
    ex = examples_from(r, tok, 10**9)
    lengths += [len(ids) for ids, _, _ in ex]
skipped = sum(n > args.max_len for n in lengths)
print("=" * 100)
print(f"{len(rows)} conversations, {total} assistant turns → {len(lengths)} examples")
print(
    f"tokens per example: median {statistics.median(lengths):.0f}, "
    f"p95 {sorted(lengths)[int(len(lengths) * 0.95)]}, max {max(lengths)}"
)
print(f"over --max-len {args.max_len}: {skipped} (skipped in training)")
print(f"total training tokens per epoch: {sum(n for n in lengths if n <= args.max_len):,}")
