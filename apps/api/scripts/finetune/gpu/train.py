"""LoRA fine-tune of the base model on the teacher traces (bf16, no quantization: for a 48–96 GB GPU).

    python train.py --base Qwen/Qwen3.5-9B --train train.jsonl --val val.jsonl --out out

Saves the adapter after every epoch (out/checkpoint-*) and the best one by validation loss in
out/best. Only the adapter is trained and saved (~100 MB); the base weights don't change.
"""

import argparse

import torch
from datasets import Dataset
from peft import LoraConfig, get_peft_model
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    Trainer,
    TrainingArguments,
)

from common import examples_from, load_jsonl

p = argparse.ArgumentParser()
p.add_argument("--base", required=True)
p.add_argument("--train", default="train.jsonl")
p.add_argument("--val", default="val.jsonl")
p.add_argument("--out", default="out")
p.add_argument("--max-len", type=int, default=8192)
p.add_argument("--epochs", type=float, default=3)
p.add_argument("--lr", type=float, default=1e-4)
p.add_argument("--rank", type=int, default=16)
p.add_argument("--batch", type=int, default=1)
p.add_argument("--grad-accum", type=int, default=8)
args = p.parse_args()

tok = AutoTokenizer.from_pretrained(args.base)
if tok.pad_token is None:
    tok.pad_token = tok.eos_token


def to_dataset(path):
    ids, labels = [], []
    for row in load_jsonl(path):
        for i, l, _ in examples_from(row, tok, args.max_len):
            ids.append(i)
            labels.append(l)
    print(f"{path}: {len(ids)} examples")
    return Dataset.from_dict({"input_ids": ids, "labels": labels})


train_ds, val_ds = to_dataset(args.train), to_dataset(args.val)


def collate(batch):
    n = max(len(b["input_ids"]) for b in batch)
    pad = lambda xs, v: xs + [v] * (n - len(xs))  # noqa: E731
    return {
        "input_ids": torch.tensor([pad(b["input_ids"], tok.pad_token_id) for b in batch]),
        "labels": torch.tensor([pad(b["labels"], -100) for b in batch]),
        "attention_mask": torch.tensor([pad([1] * len(b["input_ids"]), 0) for b in batch]),
    }


# Qwen3.5-9B is a vision-language checkpoint. AutoModelForCausalLM loads its text model only
# (Qwen3_5ForCausalLM: vision tower and MTP head skipped, `model.language_model.*` renamed),
# so LoRA's "all-linear" never touches the vision layers. A weight that failed to load would
# be randomly initialized and train garbage, so stop if any is missing.
model, info = AutoModelForCausalLM.from_pretrained(
    args.base, torch_dtype=torch.bfloat16, attn_implementation="sdpa", output_loading_info=True
)
missing = [k for k in info["missing_keys"] if k != "lm_head.weight" or not model.config.tie_word_embeddings]
if missing:
    raise SystemExit(f"{len(missing)} weights did not load, e.g. {missing[:5]}")
print(f"Loaded {type(model).__name__}; skipped {len(info['unexpected_keys'])} non-text weights")
model.gradient_checkpointing_enable()
model.enable_input_require_grads()
model = get_peft_model(
    model,
    LoraConfig(
        r=args.rank,
        lora_alpha=args.rank * 2,
        lora_dropout=0.05,
        target_modules="all-linear",
        task_type="CAUSAL_LM",
    ),
)
model.print_trainable_parameters()

trainer = Trainer(
    model=model,
    train_dataset=train_ds,
    eval_dataset=val_ds,
    data_collator=collate,
    args=TrainingArguments(
        output_dir=args.out,
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        lr_scheduler_type="cosine",
        warmup_ratio=0.03,
        per_device_train_batch_size=args.batch,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=args.grad_accum,
        bf16=True,
        logging_steps=5,
        eval_strategy="epoch",
        save_strategy="epoch",
        save_total_limit=3,
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        report_to="none",
        remove_unused_columns=False,
    ),
)
trainer.train()
trainer.save_model(f"{args.out}/best")
tok.save_pretrained(f"{args.out}/best")
print(f"Best adapter (lowest validation loss) saved to {args.out}/best")
