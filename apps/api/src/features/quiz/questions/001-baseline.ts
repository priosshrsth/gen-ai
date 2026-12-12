import { defineQuiz, FAMILIARITY } from "./define";

const AGENT = "apps/api/src/features/chat/chat.agent.ts";
const SERVICE = "apps/api/src/features/chat/chat.service.ts";
const MODEL = "apps/api/src/llm/model.ts";

export const baselineQuiz = defineQuiz({
  id: "baseline",
  title: "Baseline: where am I?",
  description:
    'A first check across LLM basics, local models, tools and agents. Answer in your own words without looking anything up. "No idea" is a good answer: it tells me where to start.',
  sections: [
    {
      title: "LLM basics",
      questions: [
        {
          id: "tokens-context",
          kind: "text",
          prompt:
            "What is a token, and what is a model's **context window**? What happens when a conversation gets longer than it?",
          rubric:
            'Core idea (needed for solid): a token is a small piece of text (often part of a word), which the model\'s own tokenizer maps to an integer ID; the context window is the maximum number of tokens in one request (system prompt + history + tool results + the reply); going over it means an error or truncation, usually dropping the oldest part. "A token is the integer ID for a piece of text" is correct. "One ID per message" is wrong, and so is "the model loads part of it" if it implies the cut-off part is still used. Nice additions: about 4 characters per token in English; over num_ctx, Ollama\'s /api/chat silently drops the oldest messages but keeps the system prompt (verified); summarizing or trimming as the fix. Don\'t claim Ollama drops the system prompt.',
        },
        {
          id: "stateless-memory",
          kind: "text",
          prompt:
            'An LLM has no memory between calls. So how does a chatbot "remember" what you said three messages ago?',
          rubric:
            "Core idea (needed for solid): the model remembers nothing between calls; the app stores the conversation and re-sends the whole history (or the relevant part) on every call. Any correct description of where it's stored (browser, database, checkpointer) is fine. Nice additions: in this app the browser keeps chats in localStorage and useChat sends all messages each request; MemorySaver also keeps a copy in the API's RAM; longer history means more tokens and cost per call.",
        },
        {
          id: "message-roles",
          kind: "text",
          prompt:
            "What do the message roles `system`, `user`/`human`, `assistant`/`ai` and `tool` each mean?",
          rubric:
            "Core idea (needed for solid): system = the developer's instructions (behavior, rules, can be built dynamically); user/human = what the person typed; assistant/ai = the model's own earlier replies, re-sent as history; tool = the result of running a tool, sent back to the model. All four roughly right is solid. Nice additions: an assistant message can carry tool calls; a tool message is linked to its call by tool_call_id; the loop system → human → ai (tool call) → tool → ai.",
        },
        {
          id: "temperature",
          kind: "text",
          prompt: "What does `temperature` control? When would you set it to 0?",
          rubric:
            "Core idea (needed for solid): temperature controls how the next token is picked from the model's probabilities: low = the most likely tokens (focused, repeatable), high = more varied or random (creative, more drift). Set it to 0 (or near) when there's one right answer: extraction, classification, JSON or structured output, tool arguments, grading. \"Creativity vs consistency\" counts as correct. Nice additions: even 0 isn't perfectly deterministic; model makers publish recommended values; qwen3.5:9b defaults to 1.",
        },
      ],
    },
    {
      title: "Local models",
      questions: [
        {
          id: "vram-quantization",
          kind: "text",
          prompt:
            "`qwen3.5` on your RTX 3080 (10 GB VRAM): what decides whether a model fits, and what does a name like `q4_K_M` mean?",
          rubric:
            "Core idea (needed for solid): what has to fit is mainly the weights (roughly parameters × bits per weight) plus the KV cache, which grows with context length; if it doesn't fit, layers spill to CPU/RAM and it gets much slower. q4 = each weight stored in about 4 bits instead of 16. Saying K is about how it was quantized is correct (llama.cpp k-quants: block-wise quantization with per-block scales). M = medium: some sensitive tensors kept at higher precision. Wrong if claimed: MoE active parameters reduce memory (they reduce compute; all weights must still be loaded); GGUF means offloaded to RAM (it's a file format; offloading is a runtime choice). Missing the KV cache alone doesn't prevent solid if the rest is right; list it as an addition.",
        },
        {
          id: "tool-calling-support",
          kind: "text",
          prompt: 'Can every local model call tools? What makes a model "support tool calling"?',
          rubric:
            "Core idea (needed for solid): no, not every model can call tools. A model must be trained (with a chat template that has a tool format) to decide when to use a tool and emit a structured call (name + JSON arguments); the framework sends the tool schemas, parses the call, runs the code and returns the result. Saying tool calling is only a framework feature and not part of the model is wrong. Crediting the framework with running the tool is correct. Nice additions: Ollama lists it as a model capability (ollama show → tools); small models call tools less reliably.",
        },
        {
          id: "what-ollama-does",
          kind: "text",
          prompt: "What is Ollama actually doing when your API calls it? Where does the model run?",
          rubric:
            "Core idea (needed for solid): Ollama is a local server (HTTP on localhost:11434, built on llama.cpp) that loads the model's weights into your GPU's VRAM (spilling to CPU/RAM if needed) and runs inference on your machine; your API sends it messages over HTTP and gets generated tokens back (streamed). Nothing goes to the cloud. Nice additions: it applies the model's chat template and tokenizes; parses tool calls and thinking into structured output; keeps the model loaded for a while (keep_alive) then unloads it; @langchain/ollama is the HTTP client.",
        },
      ],
    },
    {
      title: "Tools",
      questions: [
        {
          id: "who-runs-tools",
          kind: "text",
          prompt:
            'When an agent "calls a tool", who runs the tool code: the model, LangChain, or Ollama? Describe the steps.',
          rubric:
            'Core idea (needed for solid): your code runs the tool, through LangChain\'s agent loop in your API process. The model only asks for it, and Ollama only runs the model and parses its output. Steps: the tool schemas are sent with the messages → the model replies with a tool call (name + arguments) → the agent runs your function → the result goes back as a tool message → the model is called again and answers (or calls another tool). "LangChain runs it" and "my API runs it" both count as correct.',
        },
        {
          id: "tool-anatomy",
          kind: "text",
          prompt:
            "A tool has a name, a description and a zod schema. What is each one used for, and which does the model actually see?",
          rubric:
            "Core idea (needed for solid): name = the identifier the model uses to request the tool; description = tells the model what it does and when to use it (the main thing it chooses by); zod schema = the arguments, converted to JSON Schema for the model and used by LangChain to validate the arguments before running. The model sees all three (as a JSON tool definition), but never the function's code. Nice additions: field .describe() texts are sent too; good descriptions matter more for small models.",
        },
        {
          id: "provider-tools",
          kind: "text",
          prompt:
            '`{ googleSearch: {} }` is a "provider tool". How is it different from a tool you write yourself, like the commented-out `getWeatherTool`?',
          refs: [MODEL, AGENT],
          rubric:
            "Core idea (needed for solid): the model provider's API (Google's servers) executes a provider tool, while your own agent executes a tool you write. Framing them as the same mechanism (the model requests a tool, something runs it and feeds the result back) where the only difference is whose side runs it (Google's backend instead of your API) is CORRECT. Don't mark it down for saying they're \"fundamentally the same\". Nice additions, not required for solid: from your app you can't customise, log or mock it, and no tool message appears in your history; it only works with that provider (why providerTools is [] for the local model); it's only a config object, with no function or schema of yours.",
        },
      ],
    },
    {
      title: "Agents (createAgent)",
      questions: [
        {
          id: "agent-loop",
          kind: "text",
          prompt:
            'What does `createAgent` do that a single `model.invoke()` call doesn\'t? What is the "agent loop", and when does it stop?',
          refs: [AGENT],
          rubric:
            "Core idea (needed for solid): model.invoke() is one call that returns one message; if that message asks for a tool, nothing runs it. createAgent wraps the model and tools in a loop: call the model → if it asked for tools, run them and add the results as tool messages → call the model again, until it replies without any tool calls (the stop condition). Nice additions: it also handles the system prompt, state, checkpointer, middleware, structured output and a recursion or step limit that stops runaway loops.",
        },
        {
          id: "checkpointer-thread",
          kind: "text",
          prompt:
            "`chat.agent.ts` passes `checkpointer: new MemorySaver()`, and the service passes `thread_id`. What do these two do together? Where is that memory stored, and what happens when the API restarts?",
          refs: [AGENT, SERVICE],
          rubric:
            "Core idea (needed for solid): the checkpointer saves the agent's state (its messages) after each step, keyed by thread_id; the next call with the same thread_id loads that state, so the conversation continues. MemorySaver keeps it in the API process's RAM, so it's lost when the API restarts. Nice additions: a database checkpointer (Postgres, e.g. on CedarDB) makes it persistent; with a checkpointer, running without a thread_id throws an error.",
        },
        {
          id: "history-plus-checkpointer",
          kind: "text",
          prompt:
            "The frontend sends the **full** message history on every request, and the agent also has a checkpointer for the same `thread_id`. Could that cause a problem? What would you check?",
          refs: [SERVICE],
          rubric:
            "Core idea (needed for solid): yes, a problem: the history gets duplicated. The checkpointer already holds the thread's earlier messages, and the frontend re-sends all of them, so each turn appends the full history again. (Verified for this app: toBaseMessages creates messages without ids, so LangGraph's message reducer can't de-duplicate them.) The model then sees repeated history and the context grows fast. Solid needs the duplication or \"two sources of history\" idea plus a sensible way to check it (inspect the agent's state for the thread, count the messages per turn, or look at the model input in a LangSmith trace). Nice additions: fixes are to send only the new message (prepareSendMessagesRequest) and rely on the checkpointer, or to drop the checkpointer and rely on the frontend's history.",
        },
        {
          id: "context-vs-state",
          kind: "text",
          prompt:
            "What's the difference between `contextSchema` (your `chatContextSchema`) and the agent's state/messages?",
          refs: [AGENT],
          rubric:
            "Core idea (needed for solid): context (contextSchema) is per-run, read-only data you pass when invoking (e.g. user id, settings); it isn't saved by the checkpointer and the model doesn't see it unless a tool, middleware or dynamic prompt uses it. State is the agent's working data, mainly the messages list, which the model sees, which changes every step, and which the checkpointer saves. Nice additions: tools read context via runtime.context; custom state fields can be added too.",
        },
        {
          id: "stream-modes",
          kind: "text",
          prompt: '`streamMode: ["values", "messages"]`: what do you think each mode streams?',
          refs: [SERVICE],
          rubric:
            'Core idea (needed for solid): "values" streams the full state (e.g. the whole messages list) after each step; "messages" streams the LLM\'s output token by token as message chunks. Roughly "whole snapshots vs token-level chunks" is correct. Nice additions: other modes are "updates" (only what each step changed), "custom" (data a tool writes) and "debug"; toUIMessageStream uses both here, tokens for live text and values for complete messages.',
        },
      ],
    },
    {
      title: "Beyond the basics",
      questions: [
        {
          id: "structured-output",
          kind: "choice",
          prompt: "Structured output (getting typed JSON back from the model). Do you know it?",
          options: FAMILIARITY,
          rubric:
            "Self-assessment, so there's no right answer to the choice itself. Verdict from the choice: Yes = solid, unless the note shows a misunderstanding; A little = partial; No = gap. Topic: structured output: making the model return JSON that matches a schema (e.g. zod via withStructuredOutput or createAgent's responseFormat), so the result is typed data instead of free text. In notes, explain what it is and why it matters for this project in two or three sentences, and respond to their note if they wrote one.",
        },
        {
          id: "middleware",
          kind: "choice",
          prompt:
            "Middleware (e.g. summarizing long history, human approval before a tool runs, changing the model per request). Do you know it?",
          options: FAMILIARITY,
          rubric:
            "Self-assessment, so there's no right answer to the choice itself. Verdict from the choice: Yes = solid, unless the note shows a misunderstanding; A little = partial; No = gap. Topic: middleware: hooks around the agent loop that can change the model call or the state, e.g. summarizing long history, asking a human before a tool runs, switching models. In notes, explain what it is and why it matters for this project in two or three sentences, and respond to their note if they wrote one.",
        },
        {
          id: "mcp",
          kind: "choice",
          prompt: "MCP (Model Context Protocol) servers as tool sources. Do you know it?",
          options: FAMILIARITY,
          rubric:
            "Self-assessment, so there's no right answer to the choice itself. Verdict from the choice: Yes = solid, unless the note shows a misunderstanding; A little = partial; No = gap. Topic: MCP: a standard protocol for tool servers, so an agent can use tools that run in a separate process or service, via @langchain/mcp-adapters. In notes, explain what it is and why it matters for this project in two or three sentences, and respond to their note if they wrote one.",
        },
        {
          id: "rag",
          kind: "choice",
          prompt:
            "RAG (embeddings, vector stores, retrieval). You have pgvector in `docker-dev`. Do you know it?",
          options: FAMILIARITY,
          rubric:
            "Self-assessment, so there's no right answer to the choice itself. Verdict from the choice: Yes = solid, unless the note shows a misunderstanding; A little = partial; No = gap. Topic: RAG: embedding documents into vectors, finding the most relevant ones for a question, and putting them in the prompt (CedarDB has a built-in vector type). In notes, explain what it is and why it matters for this project in two or three sentences, and respond to their note if they wrote one.",
        },
        {
          id: "langsmith",
          kind: "choice",
          prompt: "LangSmith: have you opened a trace and understood what it showed?",
          options: FAMILIARITY,
          rubric:
            "Self-assessment, so there's no right answer to the choice itself. Verdict from the choice: Yes = solid, unless the note shows a misunderstanding; A little = partial; No = gap. Topic: LangSmith: tracing each run (model calls, tool calls, inputs, outputs, tokens, timing) to debug and evaluate an agent. In notes, explain what it is and why it matters for this project in two or three sentences, and respond to their note if they wrote one.",
        },
      ],
    },
    {
      title: "Goals",
      questions: [
        {
          id: "target-agent",
          kind: "text",
          prompt:
            "What's one agent you'd like to have built by the end? (e.g. a weather and news assistant, a tool that chats with your NEPSE portfolio, a coding helper, something that reads your notes)",
          rubric:
            'There\'s no right or wrong answer: this is a goal. Solid if they named an agent or use case; gap only if empty or "no idea". In notes, say which capabilities it needs (tools, memory, RAG, structured output, streaming…) and which lessons in lessons/README.md build toward it.',
        },
        {
          id: "learning-style",
          kind: "choice",
          prompt: "How do you prefer to learn?",
          options: [
            "Short explanation first, then code",
            "Give me a broken or empty file and let me work it out",
            "A mix of both",
          ],
          rubric:
            "There's no right or wrong answer: this is a preference. Solid for any choice. In notes, acknowledge it in one or two sentences and say how the lessons will be shaped by it.",
        },
      ],
    },
  ],
});
