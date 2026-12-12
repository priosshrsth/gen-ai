import { spyOn } from "bun:test";

// Test fake: Open-Meteo behind `fetch`, so weather tests never hit the network.
// Routes by host and records every URL requested.

const geocodingResults: Record<string, unknown[]> = {
  Kathmandu: [
    {
      name: "Kathmandu",
      latitude: 27.7,
      longitude: 85.32,
      admin1: "Bagmati Province",
      country: "Nepal",
    },
  ],
};

const forecast = {
  timezone: "Asia/Kathmandu",
  current: {
    time: "2026-11-22T22:00",
    temperature_2m: 12.6,
    apparent_temperature: 11.8,
    relative_humidity_2m: 73,
    weather_code: 0,
    wind_speed_10m: 1.5,
  },
  daily: {
    time: ["2026-11-22", "2026-11-23"],
    weather_code: [0, 61],
    temperature_2m_max: [21.2, 18],
    temperature_2m_min: [10.4, 9.6],
    precipitation_probability_max: [0, 80],
  },
};

/** Installs the fake. Call `requested.length = 0` between tests (e.g. in `afterEach`). */
export function fakeOpenMeteo() {
  const requested: URL[] = [];
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(((
    input: string | URL | Request,
  ) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requested.push(url);
    if (url.hostname.startsWith("geocoding-api")) {
      return Promise.resolve(
        Response.json({ results: geocodingResults[url.searchParams.get("name") ?? ""] }),
      );
    }
    return Promise.resolve(Response.json(forecast));
  }) as typeof fetch);

  /** Makes the next request fail with an HTTP 502. */
  const failNextRequest = () =>
    fetchSpy.mockImplementationOnce((() =>
      Promise.resolve(
        new Response("boom", { status: 502, statusText: "Bad Gateway" }),
      )) as unknown as typeof fetch);

  return { requested, failNextRequest };
}
