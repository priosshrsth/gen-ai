import { createAgent } from "langchain";

// import { getWeatherTool } from "#src/features/weather/weather.tool";
import { chatModel, providerTools } from "#src/llm/model";
import { chatContextSchema } from "./chat.context";
import { MemorySaver } from "@langchain/langgraph";

const systemPrompt = `You are a helpful knowledgable person that wants to get and give correct and upto date information to people. You provide helpful reply when queried.
Rules:
 - Think step-by-step
 - When you need something that you do not know, you try to call the necessary tool
 - If you are unable to do anything provide with helpful feedback on why you could not do it. And what user should do instead.
 - If you could have provided good answer only if user had provided some more details then ask user to provide it.
  `;

export const chatAgent = createAgent({
  model: chatModel,
  systemPrompt,
  tools: [...providerTools],
  checkpointer: new MemorySaver(),
  contextSchema: chatContextSchema,
});
