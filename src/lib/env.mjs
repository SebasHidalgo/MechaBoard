// Environment variables, one schema per context: the app, the scripts, the tests.
// docs/environment.md describes each one; `pnpm env:check` keeps this file, .env.example and that page
// in step with the code.
import { z } from "zod";

const blank = (v) => (v === "" ? undefined : v);
const opt = (s) => z.preprocess(blank, s.optional());
const req = (s) => z.preprocess(blank, s);

const pgUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\/\S+$/, "must be a postgresql:// URL");
const httpUrl = z.url({
  protocol: /^https?$/,
  error: "must be an http(s) URL",
});
const flag = z.enum(["0", "1"], { error: 'must be "0" or "1"' });
const prefixed = (prefix, what) =>
  z
    .string()
    .regex(new RegExp(`^${prefix}\\S+$`), `must be ${what} (${prefix}…)`);
// pg takes the host from a ?host= parameter over the URL's own, so neither may point elsewhere.
const localPg = pgUrl.refine((u) => {
  const url = new URL(u);
  return (
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    !url.searchParams.has("host") &&
    !url.searchParams.has("hostaddr")
  );
}, "must point to a local Postgres (localhost or 127.0.0.1, no ?host=)");

// Set by the platform (Vercel, GitHub Actions, Node), never by hand.
const platform = {
  CI: opt(z.string()),
  VERCEL_ENV: opt(z.enum(["production", "preview", "development"])),
  VERCEL_BRANCH_URL: opt(z.string()),
};

// Needed only on Vercel: locally the pilot form answers with its retry message without them.
const VERCEL_ONLY = ["RESEND_API_KEY", "LEAD_NOTIFY_EMAIL", "IP_HASH_SALT"];

// The app: checked by next.config.ts on every `next dev`, `next build` and `next start`.
export const appSchema = z.object({
  ...platform,
  NEXT_PUBLIC_SUPABASE_URL: req(httpUrl),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: req(
    z
      .string()
      .regex(
        /^(sb_publishable_|eyJ)\S+$/,
        "must be a Supabase publishable key (sb_publishable_…)",
      ),
  ),
  DATABASE_URL: req(pgUrl),
  RESEND_API_KEY: opt(prefixed("re_", "a Resend API key")),
  LEAD_NOTIFY_EMAIL: opt(z.email({ error: "must be an email address" })),
  APP_EMAIL_FROM: opt(z.email({ error: "must be an email address" })),
  APP_URL: opt(httpUrl),
  IP_HASH_SALT: opt(z.string().min(32, "must be at least 32 characters")),
  ENABLE_DEV_ROUTES: opt(flag),
  NEXT_PUBLIC_BRAKE_TEST: opt(flag),
  PILOT_FAKE: opt(flag),
  PILOT_FAKE_LOG: opt(z.string()),
  NEXT_DIST_DIR: opt(z.string()),
});

// Scripts in tools/ and prisma.config.ts; each one requires only the variables it uses.
export const scriptSchema = z.object({
  ...platform,
  DIRECT_URL: opt(pgUrl),
  DATABASE_URL: opt(pgUrl),
  NEXT_PUBLIC_SUPABASE_URL: opt(httpUrl),
  SUPABASE_ACCESS_TOKEN: opt(prefixed("sbp_", "a Supabase access token")),
  GOOGLE_OAUTH_CLIENT_ID: opt(
    z
      .string()
      .regex(
        /^\S+\.apps\.googleusercontent\.com$/,
        "must end in .apps.googleusercontent.com",
      ),
  ),
  GOOGLE_OAUTH_CLIENT_SECRET: opt(z.string().min(10, "looks too short")),
  RESEND_SMTP_KEY: opt(prefixed("re_", "a Resend API key")),
  APP_EMAIL_FROM: opt(z.email({ error: "must be an email address" })),
  BLENDER_BIN: opt(z.string()),
});

// Test runners (Playwright, Vitest) and the specs they run.
export const testSchema = z.object({
  ...platform,
  PORT: opt(z.coerce.number().int().positive()),
  E2E_FULL: opt(flag),
  VISUAL: opt(flag),
  DEV_OFF_URL: opt(httpUrl),
  PILOT_FAKE_LOG: opt(z.string()),
  AUTH_SHOTS: opt(z.string()),
  MAILPIT_URL: opt(httpUrl),
  TEST_ADMIN_URL: opt(localPg),
  TEST_DATABASE_URL: opt(localPg),
  DATABASE_URL: opt(pgUrl),
});

// The app's variables, with the rules that depend on where it runs.
/** @param {Record<string, string | undefined>} [source] */
export function appEnv(source = process.env) {
  const extra = [];
  if (
    source.NEXT_PUBLIC_BRAKE_TEST === "1" &&
    source.VERCEL_ENV === "production"
  )
    extra.push(
      "  NEXT_PUBLIC_BRAKE_TEST: not allowed when VERCEL_ENV=production",
    );
  return parseEnv(
    appSchema,
    "app",
    [
      ...(source.VERCEL_ENV ? VERCEL_ONLY : []),
      // Production links start at its own domain, never a guess.
      ...(source.VERCEL_ENV === "production" ? ["APP_URL"] : []),
    ],
    source,
    extra,
  );
}

// Parses `source` and requires `keys`; throws one message that lists every problem.
/**
 * @template {z.ZodType} S
 * @param {S} schema
 * @param {string} context
 * @param {string[]} [keys]
 * @param {Record<string, string | undefined>} [source]
 * @param {string[]} [extra]
 * @returns {z.infer<S>}
 */
export function parseEnv(
  schema,
  context,
  keys = [],
  source = process.env,
  extra = [],
) {
  const r = schema.safeParse(source);
  const problems = (r.success ? [] : r.error.issues).map(
    (i) =>
      `  ${String(i.path[0])}: ${blank(source[i.path[0]]) === undefined ? "missing" : i.message}`,
  );
  for (const k of keys) if (!blank(source[k])) problems.push(`  ${k}: missing`);
  problems.push(...extra);
  if (problems.length)
    throw new Error(
      `Missing or malformed environment variables (${context}):\n${[...new Set(problems)].join("\n")}\nSee docs/environment.md.`,
    );
  return r.data;
}
