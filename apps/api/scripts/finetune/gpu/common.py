"""Shared by check_format.py and train.py: turns one trace into training examples.

Every assistant turn becomes its own example: the conversation up to and including that turn,
rendered with the model's own chat template (tools included), with the loss on that turn only.
Rendering the turn as the *last* one matches inference: each turn the model writes at run time is
generated after a prompt that ends there (with Qwen's empty <think></think> block when thinking is
off), while the template re-renders earlier turns without it.
"""

import json

ASSISTANT_START = "<|im_start|>assistant\n"
END = "<|im_end|>"


def load_jsonl(path):
    with open(path) as f:
        return [json.loads(line) for line in f if line.strip()]


def render(tokenizer, messages, tools):
    return tokenizer.apply_chat_template(
        messages, tools=tools, tokenize=False, enable_thinking=False
    )


def examples_from(row, tokenizer, max_len):
    """[(input_ids, labels)] for one {"messages", "tools"} row; turns over max_len are skipped."""
    messages, tools = row["messages"], row["tools"]
    out = []
    for i, m in enumerate(messages):
        if m["role"] != "assistant":
            continue
        text = render(tokenizer, messages[: i + 1], tools)
        start = text.rfind(ASSISTANT_START)
        if start < 0:
            raise ValueError("chat template has no ChatML assistant marker: check the template")
        start += len(ASSISTANT_START)
        end = text.find(END, start)
        end = len(text) if end < 0 else end + len(END)
        enc = tokenizer(text, return_offsets_mapping=True, add_special_tokens=False)
        ids = enc["input_ids"]
        if len(ids) > max_len:
            continue
        labels = [
            tok if (s >= start and e <= end and e > s) else -100
            for tok, (s, e) in zip(ids, enc["offset_mapping"])
        ]
        out.append((ids, labels, text[start:end]))
    return out
