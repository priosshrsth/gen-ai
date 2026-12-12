// Fail `dev`/`build` early on a bad env. client.env.ts parses on import and throws if invalid.
try {
  await import("src/config/client.env");
  console.info("✓ web: environment validated");
} catch (error) {
  console.error(`✗ web: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
