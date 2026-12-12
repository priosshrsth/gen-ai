"""Folds the LoRA adapter into the base weights: a normal full model, ready for GGUF conversion.

    python merge.py --base Qwen/Qwen3.5-9B --adapter out/best --out merged
"""

import argparse

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

p = argparse.ArgumentParser()
p.add_argument("--base", required=True)
p.add_argument("--adapter", default="out/best")
p.add_argument("--out", default="merged")
args = p.parse_args()

model = AutoModelForCausalLM.from_pretrained(args.base, torch_dtype=torch.bfloat16)
model = PeftModel.from_pretrained(model, args.adapter).merge_and_unload()
model.save_pretrained(args.out, safe_serialization=True)
AutoTokenizer.from_pretrained(args.base).save_pretrained(args.out)
print(f"Merged model saved to {args.out}")
