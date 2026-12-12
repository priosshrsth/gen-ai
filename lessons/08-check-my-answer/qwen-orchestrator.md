# The first "Check now": Qwen orchestrates, Claude grades (removed 2 Dec 2026)

The quiz's live check used to be a LangChain agent. The local model (Qwen) was the orchestrator: it called a
`grade_answer` tool, which ran Claude, and then wrote a one-line follow-up itself. It was removed because Qwen's
follow-ups made things up. It once told you to "count tokens with Ollama's ollama dev tool", a tool that doesn't
exist. Now Claude writes the verdict, notes _and_ follow-up (`apps/api/src/features/quiz/claude-grader.service.ts`).

The lesson in it: **the last model to touch the output decides how accurate it is.** A tool can return correct data
and a weaker model can still add invented details when it writes the final text.

It's kept here because it's a compact, real example of things lessons 3–5 teach: a tool that reads
`runtime.context` (so the model can't misquote the answer), `runtime.writer` streaming from inside a tool, and
`streamMode: ["custom", "messages"]`. For the project in lesson 8, you could rebuild it, and make the follow-up
trustworthy (e.g. only allow the local model to rephrase Claude's notes, or have it pass through a check).

It used `localChatModel` from `apps/api/src/llm/model.ts`: `createOllamaChat(appConfig.llm.local, { think: false })`.

## `quiz-check.agent.ts`

```ts
import { createAgent } from "langchain";

import { localChatModel } from "#src/llm/model";

import { quizCheckContextSchema } from "./quiz-check.context";
import { gradeAnswerTool } from "./quiz-grade.tool";

// The local model (Qwen) as an orchestrator: it doesn't grade, it decides to call the grader and
// then coaches. A small, fast model can do this well; the hard judgement goes to Claude via the tool.

const systemPrompt = `You coach a developer who is learning local LLMs, LangChain agents and tools. They just answered a quiz question. You don't grade answers yourself: Claude does, through the grade_answer tool.

1. First call grade_answer, exactly once. In firstTake, write your own one-sentence impression of the answer.
2. When it returns Claude's verdict and notes, reply with ONE follow-up for the learner, at most two sentences: a question to think about, or a small thing to try in their code, that builds on what was missing. If the verdict is solid, suggest the next step deeper. Don't repeat the notes or restate the verdict. Plain text, no heading.
If grading failed, say so in one sentence.`;

// No checkpointer: each check is a fresh, one-off run.
export const quizCheckAgent = createAgent({
  model: localChatModel,
  systemPrompt,
  tools: [gradeAnswerTool],
  contextSchema: quizCheckContextSchema,
});
```

## `quiz-check.context.ts`

```ts
import z from "zod";

import type { CheckTarget } from "./quiz.service";
import type { Feedback } from "./quiz.types";

// Per-run data for the quiz-check agent, passed via `agent.stream(..., { context })`. The model
// never sees it; tools read it from `runtime.context`. So the model can't mistype the question id
// or misquote the answer: it only decides *when* to grade.
//
// `session` is deliberately mutable: the tool records what it did, so the caller (and a second,
// accidental tool call) can see it. One session per HTTP request, never shared.
export type CheckSession = {
  target: CheckTarget & { answer: string };
  toolCalled: boolean;
  feedback: Feedback | null;
};

export const quizCheckContextSchema = z.object({
  session: z.custom<CheckSession>(),
});

export type QuizCheckContext = z.infer<typeof quizCheckContextSchema>;
```

## `quiz-grade.tool.ts`

```ts
import { tool, type ToolRuntime } from "langchain";
import z from "zod";

import type { CheckSession } from "./quiz-check.context";
import { gradeAndSave } from "./quiz-grade.service";
import type { CheckEvent } from "./quiz.types";

// Thin adapter over quiz-grade.service.ts. Two things worth noticing:
// - The answer comes from `runtime.context`, not from the model's arguments. The model only adds
//   its own first impression, which we show next to Claude's verdict for comparison.
// - `runtime.writer` pushes events into the agent's "custom" stream *while the tool runs*, so
//   Claude's notes reach the browser token by token instead of only when the tool returns.

type GradeToolContext = { session: CheckSession };

export const gradeAnswerTool = tool(
  async ({ firstTake }, runtime: ToolRuntime<unknown, GradeToolContext>) => {
    const session = runtime.context?.session;
    if (!session) return "No answer to grade.";
    if (session.feedback) return JSON.stringify(session.feedback); // called twice: reuse
    session.toolCalled = true;

    const emit = (event: CheckEvent) => runtime.writer?.(event);
    emit({ type: "take", text: firstTake });
    try {
      const grading = gradeAndSave(session.target, runtime.signal);
      let step = await grading.next();
      while (!step.done) {
        emit(step.value);
        step = await grading.next();
      }
      session.feedback = step.value;
      emit({ type: "feedback", feedback: step.value });
      // What the model reads next. Notes included so its follow-up can build on them.
      return JSON.stringify({ verdict: step.value.verdict, notes: step.value.notes });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      emit({ type: "error", message: `Grading failed: ${reason}` });
      // Returned, not thrown: the agent keeps running and can tell the learner.
      return `Grading failed (${reason}). Tell the learner in one sentence to try again.`;
    }
  },
  {
    name: "grade_answer",
    description:
      "Have Claude grade the learner's answer to the current question. Returns a verdict " +
      "(solid / partial / gap) and notes. Call it exactly once, before writing anything.",
    schema: z.object({
      firstTake: z
        .string()
        .describe(
          "Your own one-sentence impression of the answer before Claude grades it: what looks right or off.",
        ),
    }),
  },
);
```

## How `quiz-check.service.ts` ran it

```ts
async function* runAgent(session: CheckSession, signal?: AbortSignal): AsyncGenerator<CheckEvent> {
  const stream = await quizCheckAgent.stream(
    { messages: [{ role: "user", content: userMessage(session.target) }] },
    { signal, context: { session }, streamMode: ["custom", "messages"] },
  );
  for await (const [mode, chunk] of stream) {
    if (mode === "custom") {
      yield chunk as CheckEvent; // whatever the tool passed to runtime.writer
    } else if (mode === "messages") {
      const [message] = chunk;
      // Only text written after grading is the follow-up.
      if (session.feedback && AIMessageChunk.isInstance(message) && message.text)
        yield { type: "coach", delta: message.text };
    }
  }
}
```

If Ollama was down, or Qwen answered without calling the tool, the service graded with Claude directly.
