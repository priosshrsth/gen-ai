// Fail `dev`/`build` early on a bad env. app.env.ts parses on import and throws if invalid.
try {
  await import("#src/config/app.env");
  console.info("✓ api: environment validated");
  const { chatModelLabel } = await import("#src/llm/model");
  console.info(`✓ api: chat model ${chatModelLabel}`);
} catch (error) {
  console.error(`✗ api: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
