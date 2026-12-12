# Lesson 1: One LLM call, by hand

Everything LangChain does later is built from one thing: an HTTP request carrying a list of messages, answered
with one message. In this lesson you build that by hand, with `fetch` and Ollama, no LangChain. Three exercise
files, each with TODOs to fill in. Run them from the repo root; Ollama must be running with `qwen3.5:9b`.

| File             | You write                     | You'll see                                                    |
| ---------------- | ----------------------------- | ------------------------------------------------------------- |
| `1-tokenizer.ts` | `encode()`: a BPE tokenizer   | why any text works, and why Nepali and emoji cost more tokens |
| `2-messages.ts`  | `chat()`, `buildHistory()`    | memory, the chat template, the context window, temperature    |
| `3-tool-call.ts` | the tool definition, the loop | the `ai → tool → ai` cycle that `createAgent` automates       |

Answers are in `solutions/`. Try first: the point is the moment it clicks, not the code.

## 1. Tokens: write the tokenizer

A model reads **tokens**: integer IDs from a fixed vocabulary (qwen3.5 has ~250k). The tokenizer turns text into
those IDs. Qwen, GPT and Llama all use **byte-level BPE**, which is three steps:

1. Turn the text into its UTF-8 **bytes**. Each byte is a starting token, so _any_ text can be encoded: there is
   no "unknown word".
2. Training produced a ranked list of **merges** ("`Ġ` + `how` → `Ġhow`", where `Ġ` is a space). Find the adjacent
   pair with the best (lowest) rank and join it.
3. Repeat until no adjacent pair is in the list.

Common English words end up as one token, often with their leading space (`␣how`). Rare words split into pieces
(`␣Kath` `mand` `u`). Text the tokenizer saw less of in training, like Devanagari, gets fewer merges, so it costs
more tokens per word. That's why the same message costs different amounts on different models: each has its own
vocabulary and merges.

```sh
bun lessons/01-one-llm-call/1-tokenizer.ts " Kathmandu" " नमस्ते" " asdfqwer"
```

Done when every line ends in `✓ matches Ollama`: your tokenizer then splits text exactly like the one Ollama
uses.

**Counting tokens with Ollama.** Ollama has no tokenize command. Every reply carries `prompt_eval_count`, the
tokens the model read. `countTokens()` in `ollama.ts` sends text with `raw: true` (no chat template) and
`num_predict: 1`, so it only reads the count. In LangChain, the same number is `usage_metadata.input_tokens`.

## 2. Messages: one call, by hand

`POST /api/chat` takes `{ model, messages, options }`. Each message has a **role**:

- `system`: your instructions as the developer (rules, tone). Usually first.
- `user`: what the person typed.
- `assistant`: the model's earlier replies, sent back so it sees its own side of the conversation.
- `tool`: the result of a tool your code ran (exercise 3).

Write `chat()`, then run the four experiments. **Predict each one before you run it.**

1. **Memory.** The model is stateless: it knows only what's in this call's `messages`. Ask about something you
   said in an earlier call without sending it, and the model can't know. It may even make something up.
2. **The chat template.** The model doesn't get your JSON. Ollama renders the list into one token stream with
   special tokens (`<|im_start|>user …<|im_end|>`). "Hi, how are you" is 5 tokens of text, but the call costs 17.
3. **The context window.** `num_ctx` is how many tokens fit in one call (Ollama's default on your machine is 4096,
   far below qwen3.5's 262k maximum, to save VRAM: see the `CONTEXT` column in `ollama ps`). Over it, Ollama's `/api/chat` **silently drops the oldest messages**. No error,
   and it **keeps the system prompt**. The model then answers about notes it never saw, often with confidence.
   The usual fix is to trim or summarize old turns (lesson 7).
4. **Temperature.** At each step the model scores every possible next token. Temperature 0 always takes the top
   one, so you get (almost) the same output every run. Higher values pick less likely tokens more often: more
   variety, more drift. Use ~0 when there's one right answer: extraction, classification, JSON, tool arguments,
   grading. qwen3.5's default is 1 (`ollama show qwen3.5:9b` lists it with `top_k 20` and `top_p 0.95`, which
   also limit the choice). That's why "name a fruit" says "Apple" even at 1.5, while a whole sentence varies.

## 3. A tool call, by hand

The model never runs anything. You send tool **definitions** (name, description, JSON schema) with the request.
When the model wants one, its reply has `tool_calls` (name and arguments) instead of text. Your code runs the
function, adds the result as a `tool` message, and calls the model again. It repeats until the model answers
with no tool calls:

```
user: Should I take an umbrella in Pokhara?
assistant: asks for get_weather({"city":"Pokhara"})
tool [get_weather]: 21°C, heavy rain
assistant: Yes, take an umbrella: it's raining heavily in Pokhara.
```

That loop is the whole of an **agent**. `createAgent` (lesson 4) runs exactly this, and `get_weather` becomes a
real tool in the app's weather feature (lesson 3), the agent you said you want to build.

## Check yourself

- Exercise 1: all lines `✓`.
- Exercise 2: for each experiment, did your prediction hold? If not, why?
- Exercise 3: ask something that needs two cities. How many `tool` messages are there, and why are they all sent
  on the last call?

Then take the **Lesson 1 check-in** on `/quiz`.
