import { afterEach, expect, test } from "bun:test";

import { fakeOpenMeteo } from "#tests/fakes/open-meteo";
import { geocode, getWeatherReport } from "./weather.service";

const { requested, failNextRequest } = fakeOpenMeteo();

afterEach(() => {
  requested.length = 0;
});

const kathmandu = { label: "Kathmandu, Bagmati Province, Nepal", lat: 27.7, lng: 85.32 };

test("geocodes a city to a labelled place", async () => {
  expect(await geocode("Kathmandu")).toEqual(kathmandu);
});

test("retries with just the city when 'City, Region' finds nothing", async () => {
  expect(await geocode("Kathmandu, Somewhere")).toEqual(kathmandu);
  expect(requested.map((u) => u.searchParams.get("name"))).toEqual([
    "Kathmandu, Somewhere",
    "Kathmandu",
  ]);
});

test("returns undefined for an unknown place", async () => {
  expect(await geocode("Atlantis")).toBeUndefined();
});

test("shapes the forecast with readable conditions and weekdays", async () => {
  const report = await getWeatherReport(kathmandu, 7);

  expect(report.location).toBe(kathmandu.label);
  expect(report.current.condition).toBe("Clear sky");
  expect(report.daily[1]).toEqual({
    date: "2026-11-23",
    weekday: "Monday",
    condition: "Slight rain",
    min: 9.6,
    max: 18,
    precipitationChance: 80,
  });
  const url = requested.at(-1);
  expect(url?.searchParams.get("latitude")).toBe("27.7");
  expect(url?.searchParams.get("forecast_days")).toBe("7");
});

test("always asks for at least 3 days so 'tomorrow' is covered", async () => {
  await getWeatherReport(kathmandu, 1);
  expect(requested.at(-1)?.searchParams.get("forecast_days")).toBe("3");
});

test("throws on an API failure", async () => {
  failNextRequest();
  // Not `expect(...).rejects`: bun types its matchers as void, so lint can't tell it's awaitable.
  const error = await getWeatherReport(kathmandu, 7).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toContain("502 Bad Gateway");
});
