// Read by `bun lint` (native rules) and by the ESLint extension in editors.
// Every override below names the rule it relaxes and why — if you can't say why, delete it.
import { defineConfig, globalIgnores } from "eslint/config";
import { createNodeResolver, importX } from "eslint-plugin-import-x";
import nPlugin from "eslint-plugin-n";
import tseslint from "typescript-eslint";

// Shared by every `no-restricted-imports` below: a later block replaces the rule's options rather
// than merging them, so the per-layer blocks spread these back in.
const restrictedPaths = [
  {
    name: "@gen-ai/api/app-type",
    message: "Types only — a runtime import would pull server code into the browser bundle.",
    allowTypeImports: true,
  },
  {
    name: "@gen-ai/api/quiz-types",
    message: "Types only — a runtime import would pull server code into the browser bundle.",
    allowTypeImports: true,
  },
];
// Not `import/no-relative-parent-imports`: it resolves specifiers, so it flags `#src/*` subpath
// imports too. Ban `../` in the specifier instead.
const restrictedPatterns = [
  {
    group: ["../*", "./../*"],
    message: "No parent-relative imports — use `#src/*` (api) or `src/*` (web).",
  },
];

// apps/api: a feature owns its routes, service, agent and tools; agents/tools call services (README "API layout").
const layerRule = (patterns) => ({
  "no-restricted-imports": [
    "error",
    { paths: restrictedPaths, patterns: [...restrictedPatterns, ...patterns] },
  ],
});

export default defineConfig(
  globalIgnores([
    "**/node_modules/",
    "**/.venv/",
    "**/dist/",
    "**/out/",
    "**/coverage/",
    "**/.next/",
    "**/next-env.d.ts",
  ]),
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { import: importX, n: nPlugin },
    // Lets import/* rules follow `#src/*` subpath imports (package.json `imports`) into .ts files.
    settings: {
      "import-x/resolver-next": [createNodeResolver({ extensions: [".ts", ".tsx", ".js"] })],
      // Parse imported .ts files with the TS parser, or import/no-cycle silently skips them.
      "import-x/parsers": { "@typescript-eslint/parser": [".ts", ".tsx"] },
    },
    rules: {
      // Same as bun lint's own default: a leading `_` marks a name as intentionally unused.
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/no-non-null-assertion": "error",
      "import/no-default-export": "error",
      // Agents import services and the chat service imports its agent; this catches the day a
      // service imports an agent back.
      "import/no-cycle": "error",
      // Env goes through config/*.env.ts so it's validated in one place.
      "n/no-process-env": "error",
      "no-console": "error",
      complexity: ["error", { max: 15 }],
      "max-lines": ["error", { max: 300 }],
      "no-restricted-imports": ["error", { paths: restrictedPaths, patterns: restrictedPatterns }],
    },
  },
  {
    // Agents and tools reuse a feature's logic through its *.service.ts, never its HTTP layer.
    files: ["apps/api/src/features/**/*.agent.ts", "apps/api/src/features/**/*.tool.ts"],
    rules: layerRule([
      {
        group: ["elysia", "@elysia/*"],
        message: "Agents and tools must not depend on HTTP code. Call a *.service.ts instead.",
      },
      {
        // `regex`, not `group`: group uses gitignore syntax, where a leading `#` is a comment.
        regex: "^(#src/features/[^/]+/|\\./)[^/]+\\.(routes|schema)$",
        message: "Agents and tools may import a *.service.ts, not routes or HTTP schemas.",
      },
    ]),
  },
  {
    // Services are callable from a route, a tool, a job or a script: no HTTP framework inside.
    files: ["apps/api/src/features/**/*.service.ts"],
    rules: layerRule([
      {
        group: ["elysia", "@elysia/*"],
        message: "*.service.ts must not depend on Elysia. Keep HTTP in *.routes.ts.",
      },
    ]),
  },
  {
    // Next.js pages/layouts/routes must be default exports.
    files: ["**/app/**/*.{ts,tsx}"],
    rules: { "import/no-default-export": "off" },
  },
  {
    // Config files aren't in any tsconfig (type-aware rules would crash) and must default-export.
    files: ["**/*.config.{js,ts,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
    rules: { "import/no-default-export": "off" },
  },
  {
    // Test files grow with the cases they cover.
    files: ["**/*.test.{ts,tsx}"],
    rules: { "max-lines": "off" },
  },
  {
    // CLI scripts print to the terminal.
    files: ["**/scripts/**/*.ts"],
    rules: { "no-console": "off" },
  },
);
