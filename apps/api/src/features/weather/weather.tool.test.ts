import type { ToolMessage } from "@langchain/core/messages";
import { afterEach, expect, test } from "bun:test";

import { fakeOpenMeteo } from "#tests/fakes/open-meteo";
import type { WeatherReport } from "./weather.service";
import { getWeatherTool } from "./weather.tool";

// The forecast shaping is covered in features/weather; these cover what the tool adds: picking a
// place from args or runtime context, and turning failures into replies for the model.
const { requested, failNextRequest } = fakeOpenMeteo();

afterEach(() => {
  requested.length = 0;
});

// Tools are normally run by the agent; invoking with a tool call lets us pass runtime context.
const run = async (args: Record<string, unknown>, context?: unknown): Promise<string> => {
  const message = (await getWeatherTool.invoke(
    { id: "call_1", name: "get_weather", type: "tool_call", args },
    { context } as never,
  )) as ToolMessage;
  return message.text;
};
const runReport = async (args: Record<string, unknown>, context?: unknown) =>
  JSON.parse(await run(args, context)) as WeatherReport;

test("looks up the location the model passed", async () => {
  const report = await runReport({ location: "Kathmandu" });
  expect(report.location).toBe("Kathmandu, Bagmati Province, Nepal");
  expect(report.daily).toHaveLength(2);
});

test("uses the user's location from runtime context when no location is given", async () => {
  const report = await runReport({}, { coordinates: { lat: 1.5, lng: 2.5 } });

  expect(report.location).toBe("the user's current location");
  expect(requested).toHaveLength(1); // no geocoding call
  expect(requested[0]?.searchParams.get("longitude")).toBe("2.5");
});

test("labels context coordinates with the user's address when known", async () => {
  const report = await runReport(
    {},
    { coordinates: { lat: 1.5, lng: 2.5 }, userAddress: "Thamel, Kathmandu" },
  );

  expect(report.location).toBe("Thamel, Kathmandu");
  expect(requested).toHaveLength(1);
});

test("geocodes the user's address when there are no coordinates", async () => {
  const report = await runReport({}, { userAddress: "Kathmandu" });

  expect(report.location).toBe("Kathmandu, Bagmati Province, Nepal");
  expect(requested[0]?.hostname).toStartWith("geocoding-api");
});

test("asks for a city when there is no location at all", async () => {
  expect(await run({})).toContain("Ask the user which city");
  expect(requested).toHaveLength(0);
});

test("reports an unknown place instead of throwing", async () => {
  expect(await run({ location: "Atlantis" })).toContain('Could not find a place called "Atlantis"');
});

test("turns API failures into a message the model can relay", async () => {
  failNextRequest();
  expect(await run({ location: "Kathmandu" })).toContain("502 Bad Gateway");
});
