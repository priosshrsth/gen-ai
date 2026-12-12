import { tool, type ToolRuntime } from "langchain";
import { z } from "zod";

import { geocode, getWeatherReport, type Place } from "./weather.service";

// Thin adapter: turns a model's tool call into a feature service call, and failures into text
// the model can relay. The weather logic itself lives in features/weather.

// The slice of agent context this tool reads. Any agent whose context has these fields can use it.
type WeatherToolContext = {
  coordinates?: { lat: number; lng: number } | null;
  userAddress?: string | null;
};

type Resolved = { place: Place } | { reply: string };

async function resolvePlace(
  location: string | undefined,
  context: WeatherToolContext | undefined,
  signal?: AbortSignal,
): Promise<Resolved> {
  if (location) {
    const place = await geocode(location, signal);
    return place
      ? { place }
      : {
          reply: `Could not find a place called "${location}". Ask the user to check the spelling or name a nearby city.`,
        };
  }
  if (context?.coordinates) {
    const { lat, lng } = context.coordinates;
    return { place: { label: context.userAddress ?? "the user's current location", lat, lng } };
  }
  if (context?.userAddress) {
    const place = await geocode(context.userAddress, signal);
    return place
      ? { place }
      : { reply: "Could not find the user's saved address. Ask the user which city they mean." };
  }
  return { reply: "The user's location is unknown. Ask the user which city they mean." };
}

export const getWeatherTool = tool(
  async ({ location, days }, runtime: ToolRuntime<unknown, WeatherToolContext>) => {
    try {
      const resolved = await resolvePlace(location, runtime.context, runtime.signal);
      if ("reply" in resolved) return resolved.reply;
      return JSON.stringify(await getWeatherReport(resolved.place, days, runtime.signal));
    } catch (error) {
      // Returned (not thrown) so the model can explain the failure to the user.
      const reason = error instanceof Error ? error.message : String(error);
      return `The weather service is unavailable right now (${reason}). Tell the user to try again later.`;
    }
  },
  {
    name: "get_weather",
    description:
      "Get the current weather and a daily forecast (up to 16 days) for a place. " +
      "Use it whenever the user asks about weather, temperature, rain or what to wear. " +
      "The result lists each day with its date and weekday; pick the day(s) the user asked about.",
    schema: z.object({
      location: z
        .string()
        .optional()
        .describe(
          "City name, optionally with region or country, e.g. 'Kathmandu' or 'Paris, France'. " +
            "Omit it when the user means their own location ('here', 'my place', 'near me').",
        ),
      days: z
        .number()
        .int()
        .min(1)
        .max(16)
        .default(7)
        .describe(
          "Number of days to return, counting today as day 1 (so tomorrow is day 2). Defaults to 7.",
        ),
    }),
  },
);
