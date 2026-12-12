import { z } from "zod";

// `FOO=` in a .env arrives as "" — treat blanks as unset.
const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const clientEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.preprocess(blankToUndefined, z.url()),
  // No VERCEL_ENV/NODE_ENV fallback like the API's APP_ENV — those aren't in the
  // browser bundle, so this must be set explicitly per env.
  NEXT_PUBLIC_APP_ENV: z.preprocess(
    blankToUndefined,
    z.enum(["development", "test", "staging", "production"]),
  ),
});

class InvalidEnvError extends Error {
  override name = "InvalidEnvError";
  constructor(error: z.ZodError) {
    super(`Invalid environment variables:\n${z.prettifyError(error)}`);
  }
}

/* eslint-disable n/no-process-env -- NEXT_PUBLIC_ vars are inlined by Next.js */
// Each var is referenced literally so Next.js can inline it into client bundles — no spreading
// or dynamic access. Parsed once on module load: a bad env fails `predev`, `next build`
// (prerendering imports this) and page load with a readable error.
const result = clientEnvSchema.safeParse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
});
/* eslint-enable n/no-process-env */

if (!result.success) throw new InvalidEnvError(result.error);

export const clientEnv = result.data;
