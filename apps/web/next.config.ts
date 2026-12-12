import { resolve } from "node:path";
import type { NextConfig } from "next";

// Monorepo root: deps are hoisted there (bun workspaces), so Turbopack must resolve from it.
const monorepoRoot = resolve(import.meta.dirname, "..", "..");

const nextConfig: NextConfig = {
  // Served through portless at https://app.gen-ai.localhost.
  allowedDevOrigins: ["*.gen-ai.localhost"],
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingRoot: monorepoRoot,
  turbopack: {
    root: monorepoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
