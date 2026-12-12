"use client";

import "@openuidev/react-ui/layered/styles/index.css";

import { Renderer } from "@openuidev/react-lang";
import { ThemeProvider, useSystemThemeMode } from "@openuidev/react-ui";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";

// Renders an OpenUI Lang program sent by the API in a `data-openui` message part (charts and
// tables for report answers). The program is built by server code from the report data, never
// written by the model, so every plotted number comes from the database with its citation.
// OpenUI's CSS is the layered build (`@layer openui`), so it can't override the app's Tailwind.

export type OpenUIData = { title: string; program: string; series?: number };

// Categorical chart colors from the dataviz reference palette, in fixed order, validated
// (scripts/validate_palette.js) for up to 6 series or pie slices against the app's light and
// dark surfaces. Some light colors are under 3:1 contrast on white: every chart has a Table tab.
const LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
const DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];

/**
 * OpenUI picks n colors from the middle of an n-color palette outward (it expects a one-hue
 * ramp), starting at index floor(n/2) - floor((n-1)/2). Rotate the palette by that much so the
 * colors come out in order: series or slice 1 is always blue, 2 orange, and so on.
 */
export function inOrder(all: string[], count: number): string[] {
  const n = Math.min(Math.max(count, 1), all.length);
  const colors = all.slice(0, n);
  const start = n <= 2 ? 0 : Math.floor(n / 2) - Math.floor((n - 1) / 2);
  return colors.map((_, i) => colors[(i - start + n) % n] ?? colors[0] ?? "");
}

const palette = (all: string[], count = 1) => {
  const colors = inOrder(all, count);
  return {
    defaultChartPalette: colors,
    barChartPalette: colors,
    lineChartPalette: colors,
    horizontalBarChartPalette: colors,
    pieChartPalette: colors,
  };
};


export const isOpenUIData = (data: unknown): data is OpenUIData =>
  typeof data === "object" &&
  data !== null &&
  typeof (data as OpenUIData).program === "string" &&
  typeof (data as OpenUIData).title === "string";

export function OpenUIBlock({ data }: { data: OpenUIData }) {
  const mode = useSystemThemeMode(); // follows prefers-color-scheme, like the app's own colors
  return (
    <figure
      className="openui-block not-prose my-4 overflow-hidden rounded-xl"
      aria-label={data.title}
    >
      <ThemeProvider
        mode={mode}
        lightTheme={palette(LIGHT, data.series)}
        darkTheme={palette(DARK, data.series)}
      >
        <Renderer response={data.program} library={openuiLibrary} isStreaming={false} />
      </ThemeProvider>
    </figure>
  );
}
