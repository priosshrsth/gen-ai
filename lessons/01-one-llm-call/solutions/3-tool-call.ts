// Lesson 1 · Solution to 3-tool-call.ts: a tool call by hand. This loop is what createAgent runs.
//
//   bun lessons/01-one-llm-call/solutions/3-tool-call.ts "Should I take an umbrella in Pokhara?"
/* eslint-disable no-console -- a CLI demo */
/* eslint-disable no-restricted-imports -- solutions import the lesson's helpers from ../ */

import { MODEL, OLLAMA } from "../ollama";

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

/** What the model sees: name, description and a JSON schema for the arguments. */
const tools = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Get the current weather for a city in Nepal.",
      parameters: {
        type: "object",
        properties: { city: { type: "string", description: "City name, e.g. Kathmandu" } },
        required: ["city"],
      },
    },
  },
];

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

// The loop: call the model; if it asks for tools, run them, add the results, call again.
// Stop when it answers without asking for a tool. A limit stops a model that never stops asking.
for (let turn = 1; turn <= 5; turn++) {
  const reply = await chat(messages);
  messages.push(reply);
  if (!reply.tool_calls?.length) break;
  for (const call of reply.tool_calls) {
    const { name, arguments: args } = call.function;
    const result = name === "get_weather" ? getWeather(String(args.city)) : `Unknown tool: ${name}`;
    messages.push({ role: "tool", tool_name: name, content: result });
  }
}

// Print the whole conversation: this list is what was sent on the last call.
for (const m of messages) {
  const calls = m.tool_calls?.map(
    (c) => `${c.function.name}(${JSON.stringify(c.function.arguments)})`,
  );
  const text = calls ? `asks for ${calls.join(", ")}` : m.content;
  console.info(`${m.role.padEnd(10)}${m.tool_name ? `[${m.tool_name}] ` : ""}${text}`);
}
