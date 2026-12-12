// Lesson 1 · Exercise 3: a tool call by hand. The loop you write here is what createAgent runs.
//
//   bun lessons/01-one-llm-call/3-tool-call.ts "Should I take an umbrella in Pokhara?"
//   bun lessons/01-one-llm-call/3-tool-call.ts "Is it warmer in Kathmandu or Pokhara?"
//
// Two TODOs: the tool definition the model sees, and the loop. chat() is done (you wrote it in
// exercise 2; this one also sends `tools`). Stuck? solutions/3-tool-call.ts.
/* eslint-disable no-console -- a CLI demo */
/* eslint-disable @typescript-eslint/no-unused-vars -- imports your TODOs will use */

import { MODEL, OLLAMA } from "./ollama";

type ToolCall = { id?: string; function: { name: string; arguments: Record<string, unknown> } };
type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[]; // on an assistant message: the model asking for tools
  tool_name?: string; // on a tool message: which tool this is the result of
};

/** The real function. The model never sees this code, only the definition below. */
function getWeather(city: string): string {
  const fake: Record<string, string> = {
    kathmandu: "18°C, clear",
    pokhara: "21°C, heavy rain",
    lalitpur: "17°C, cloudy",
  };
  return fake[city.toLowerCase()] ?? `No weather data for ${city}`;
}

/**
 * What the model sees. TODO: describe get_weather for the model, in Ollama's format:
 *   { type: "function", function: { name, description, parameters } }
 * `parameters` is a JSON schema: an object with a required string property `city`.
 * The name and description are how the model decides to use it, so write them for the model.
 */
const tools: object[] = [];

async function chat(messages: Message[]): Promise<Message> {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    body: JSON.stringify({
      model: MODEL,
      messages,
      tools,
      stream: false,
      think: false,
      options: { temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`);
  return ((await res.json()) as { message: Message }).message;
}

const messages: Message[] = [
  { role: "user", content: Bun.argv[2] ?? "Should I take an umbrella in Pokhara?" },
];

// TODO: the loop. Up to 5 turns:
//   1. call chat(messages) and push the reply onto `messages`
//   2. if the reply has no `tool_calls`, the model is done: stop
//   3. otherwise, for each call: run getWeather with its arguments, and push the result as
//      { role: "tool", tool_name: <the tool's name>, content: <the result> }
// Why push the model's own reply in step 1? (Hint: the model is stateless.)

if (messages.length === 1) console.info("(Nothing was sent yet: write the loop.)");

// Print the whole conversation: this list is what was sent on the last call.
for (const m of messages) {
  const calls = m.tool_calls?.map(
    (c) => `${c.function.name}(${JSON.stringify(c.function.arguments)})`,
  );
  const text = calls ? `asks for ${calls.join(", ")}` : m.content;
  console.info(`${m.role.padEnd(10)}${m.tool_name ? `[${m.tool_name}] ` : ""}${text}`);
}
