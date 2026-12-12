// Weather lookups via Open-Meteo (https://open-meteo.com): free for non-commercial use, no API key.
// Plain functions, no LangChain or Elysia: the agent tool and any future weather.routes.ts both
// call these.

const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const REQUEST_TIMEOUT_MS = 10_000;

export type Place = { label: string; lat: number; lng: number };

type GeocodingResponse = {
  results?: {
    name: string;
    latitude: number;
    longitude: number;
    admin1?: string;
    country?: string;
  }[];
};

type ForecastResponse = {
  timezone: string;
  current: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    weather_code: number;
    wind_speed_10m: number;
  };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: (number | null)[];
  };
};

// WMO weather interpretation codes, as used by Open-Meteo's `weather_code`.
const WMO_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snowfall",
  73: "Moderate snowfall",
  75: "Heavy snowfall",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

const describeCode = (code: number) => WMO_CODES[code] ?? `Unknown (WMO code ${code})`;

async function getJson<T>(url: URL, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`Open-Meteo responded ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

async function searchPlace(name: string, signal?: AbortSignal): Promise<Place | undefined> {
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({ name, count: "1", language: "en", format: "json" }).toString();
  const top = (await getJson<GeocodingResponse>(url, signal)).results?.[0];
  if (!top) return undefined;
  const label = [top.name, top.admin1, top.country].filter(Boolean).join(", ");
  return { label, lat: top.latitude, lng: top.longitude };
}

/** Resolves a place name to coordinates. `undefined` when nothing matches. */
export async function geocode(location: string, signal?: AbortSignal): Promise<Place | undefined> {
  // Fall back to just the city when a qualified name ("Springfield, IL") finds nothing.
  const city = location.split(",")[0]?.trim() ?? location;
  return (
    (await searchPlace(location, signal)) ??
    (city !== location.trim() ? await searchPlace(city, signal) : undefined)
  );
}

export type WeatherReport = Awaited<ReturnType<typeof getWeatherReport>>;

/** Current conditions plus a daily forecast. Throws when Open-Meteo fails. */
export async function getWeatherReport(place: Place, days: number, signal?: AbortSignal) {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lng),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto", // dates and times come back in the location's local time
    // At least 3 so "tomorrow" is always covered, even if the caller asks for days=1.
    forecast_days: String(Math.max(days, 3)),
  }).toString();
  const data = await getJson<ForecastResponse>(url, signal);
  const { current, daily } = data;

  // Plain words instead of WMO codes, and weekday names so a model can map "sunday" or
  // "tomorrow" to a row without knowing today's date itself.
  return {
    location: place.label,
    timezone: data.timezone,
    units: { temperature: "°C", wind: "km/h", humidity: "%", precipitationChance: "%" },
    current: {
      localTime: current.time,
      condition: describeCode(current.weather_code),
      temperature: current.temperature_2m,
      feelsLike: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      wind: current.wind_speed_10m,
    },
    daily: daily.time.map((date, i) => ({
      date,
      weekday: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
        weekday: "long",
        timeZone: "UTC",
      }),
      condition: describeCode(daily.weather_code[i] ?? -1),
      min: daily.temperature_2m_min[i],
      max: daily.temperature_2m_max[i],
      precipitationChance: daily.precipitation_probability_max[i],
    })),
  };
}
