import { defineQuiz } from "./define";

const DIR = "lessons/01-one-llm-call";

export const lesson1Quiz = defineQuiz({
  id: "lesson-1",
  title: "Lesson 1 check-in: one LLM call, by hand",
  description: `After lesson 1 (\`${DIR}\`). Answer from what you saw running the three exercises, in your own words.`,
  sections: [
    {
      title: "Tokens",
      questions: [
        {
          id: "bytes-first",
          kind: "text",
          prompt:
            'Your tokenizer starts from **bytes**. Why does that mean no text is ever "unknown" to the model? And why does ` नमस्ते` cost more tokens than ` hello`?',
          refs: [`${DIR}/1-tokenizer.ts`],
          rubric:
            'Core idea (needed for solid): every text is UTF-8 bytes and every one of the 256 bytes is in the vocabulary, so anything can be encoded, at worst one token per byte. Merges are learned from training data: frequent sequences (common English words) were merged into single tokens; scripts seen less in training (Devanagari, whose letters are 3 bytes each) got fewer merges, so they split into more pieces. Either "less training data" or "fewer learned merges" counts. Nice additions: each model has its own vocabulary and merges, so counts differ between models; more tokens means more cost and less room in the context window.',
        },
        {
          id: "count-tokens",
          kind: "text",
          prompt:
            'How do you find out how many tokens a text is for qwen3.5, using Ollama? Why was "Hi, how are you" 5 tokens in one call and 17 in another?',
          refs: [`${DIR}/ollama.ts`],
          rubric:
            "Core idea (needed for solid): Ollama has no tokenize command or endpoint; every response reports prompt_eval_count, the number of tokens the model read. 5 is the text alone (raw: true, no chat template); 17 is what /api/chat sends: the chat template wraps the message in special tokens and role markers (<|im_start|>user … <|im_end|>, the assistant start). Nice additions: in LangChain it's usage_metadata.input_tokens; Hugging Face tokenizers or their own encode() also count; counts are per model.",
        },
      ],
    },
    {
      title: "Messages",
      questions: [
        {
          id: "made-up-answer",
          kind: "text",
          prompt:
            'In experiment 1, asked "What is my favourite city?" without the history, the model said "Paris" instead of "I don\'t know". Why does that happen, and what does it tell you about trusting a model\'s answer?',
          refs: [`${DIR}/2-messages.ts`],
          rubric:
            'Core idea (needed for solid): the model is stateless and only sees this call\'s messages, so it has no information about the city; it generates the most likely-sounding continuation rather than checking facts, and models aren\'t reliably trained to say "I don\'t know" — so it confidently made something up (a hallucination). Lesson: an answer sounding sure says nothing about it being true; correctness has to come from what you put in the context (history, tool results, documents) or from checking. Nice additions: Paris is a common answer to "favourite city" questions; lower temperature doesn\'t fix this; the quiz\'s old Qwen follow-up inventing an "ollama dev tool" was the same thing.',
        },
        {
          id: "context-overflow",
          kind: "text",
          prompt:
            "In experiment 3 the history was about 1,300 tokens and `num_ctx` was 512. What did Ollama do, what did it keep, and why is the result worse than an error?",
          refs: [`${DIR}/2-messages.ts`],
          rubric:
            "Core idea (needed for solid): the request didn't fit, so Ollama silently dropped the oldest messages (the call read ~465 tokens), but kept the system prompt (the reply still ended with PINEAPPLE) and the latest message. No error was raised, so the model answered about note 0, which it never saw, with a confident made-up code word. Worse than an error because nothing tells you it happened: wrong answers look normal. Nice additions: watch prompt_eval_count; set num_ctx deliberately (default 4096 on their machine); trim or summarize old turns (lesson 7).",
        },
        {
          id: "temperature-choice",
          kind: "text",
          prompt:
            "Your weather agent has to pick tool arguments and return its answer as JSON. What temperature would you use, and what does temperature actually change?",
          rubric:
            "Core idea (needed for solid): low, about 0, because there's one right answer (correct arguments, valid JSON) and you want repeatable output. Temperature changes how the next token is picked from the model's probabilities: low = almost always the most likely token, high = less likely tokens more often (more variety, more drift and mistakes). Nice additions: even 0 isn't perfectly deterministic; top_k/top_p also limit the choice (qwen3.5 defaults: temperature 1, top_k 20, top_p 0.95), which is why \"name a fruit\" stayed \"Apple\" at 1.5; temperature doesn't make a model know more.",
        },
      ],
    },
    {
      title: "Tool calls",
      questions: [
        {
          id: "push-own-reply",
          kind: "text",
          prompt:
            "In `3-tool-call.ts`, why do you push the model's own reply (the one with `tool_calls`) onto `messages` before the tool result? What would go wrong if you skipped it?",
          refs: [`${DIR}/3-tool-call.ts`],
          rubric:
            "Core idea (needed for solid): the model is stateless, so on the next call it only knows what's in messages. Without its own assistant message, the tool result has no request before it: the model can't see that it asked for get_weather or with which arguments, so the result is out of context, and it may call the tool again or misread the result. The conversation must read: user → assistant (tool call) → tool (result) → assistant. Nice additions: providers that use tool_call_id reject a tool message with no matching call; this is exactly what createAgent does for you.",
        },
        {
          id: "two-cities",
          kind: "text",
          prompt:
            '"Is it warmer in Kathmandu or Pokhara?" List the messages in order, say who wrote each one (you, the model, or your code), and how many HTTP calls to Ollama were made.',
          refs: [`${DIR}/3-tool-call.ts`],
          rubric:
            "Core idea (needed for solid): user (the person/you) → assistant with two tool_calls, get_weather Kathmandu and Pokhara, in one reply (the model) → two tool messages with the results (your code ran getWeather) → assistant with the final answer (the model). Two HTTP calls: one that returned the tool calls, one that returned the answer; the second sent the whole list. If they describe the model asking one city at a time (four messages more, three calls), that's a reasonable possibility, not wrong, as long as the cycle is right. Nice additions: the model never ran getWeather; the loop stops when a reply has no tool_calls.",
        },
      ],
    },
  ],
});
