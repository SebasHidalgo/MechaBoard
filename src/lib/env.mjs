// One schema per context (app, scripts, tests); docs/deploy.md §3 describes each variable.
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
const localPg = pgUrl.refine(
  isLocalUrl,
  "must point to a local Postgres (localhost or 127.0.0.1, no ?host=)",
);
const verifiedPg = pgUrl.refine(
  (v) => !weakerTls(v),
  "asks for less than TLS that verifies Supabase's certificate and the host name: leave its TLS settings out, or use sslmode=verify-full (docs/deploy.md §2.18)",
);

// An address's own TLS words, which node-postgres lets replace a connection's TLS settings.
export const TLS_PARAMS = [
  "sslmode",
  "ssl",
  "sslrootcert",
  "sslcert",
  "sslkey",
  "sslpassword",
  "sslaccept",
  "sslidentity",
  "sslnegotiation",
  "uselibpqcompat",
];

/** What a hosted address asks for instead of verified TLS ("sslmode=disable"), or null. */
export function weakerTls(/** @type {string | undefined} */ value) {
  if (isLocalUrl(value)) return null;
  try {
    const u = new URL(value ?? "");
    const asked = TLS_PARAMS.filter((p) => u.searchParams.has(p)).map(
      (p) => `${p}=${u.searchParams.get(p)}`,
    );
    return asked.some((p) => p !== "sslmode=verify-full")
      ? asked.join("&")
      : null;
  } catch {
    return null;
  }
}

/** This machine, no ?host= elsewhere (docs/deploy.md §2.1). @param {string | undefined} value */
export function isLocalUrl(value) {
  try {
    const url = new URL(value ?? "");
    return (
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      !url.searchParams.has("host") &&
      !url.searchParams.has("hostaddr")
    );
  } catch {
    return false;
  }
}

/** A hosted Postgres URL's project ref. @param {string | undefined} value */
export function projectRef(value) {
  try {
    const url = new URL(value ?? "");
    return (
      decodeURIComponent(url.username).match(
        /^postgres\.([a-z0-9]{20})$/,
      )?.[1] ??
      url.hostname.match(/^db\.([a-z0-9]{20})\.supabase\.co$/)?.[1] ??
      null
    );
  } catch {
    return null;
  }
}

const LOCAL_STACK = ["DATABASE_URL", "DIRECT_URL", "NEXT_PUBLIC_SUPABASE_URL"];
const HOSTED_HOME =
  "The hosted project's values live in .env.hosted, which only pnpm db:deploy:hosted and pnpm auth:sync read (docs/deploy.md §2.3).";

/** @param {Record<string, string | undefined>} source @param {string} who */
export function assertLocalStack(source, who) {
  const far = LOCAL_STACK.filter(
    (k) => blank(source[k]) !== undefined && !isLocalUrl(source[k]),
  );
  if (far.length)
    throw new Error(
      `${who} uses the local stack only, and ${far.join(", ")} ${far.length === 1 ? "points" : "point"} elsewhere. ${HOSTED_HOME}`,
    );
}

const VIA_DEPLOY =
  "The hosted database is reached only by GitHub's deploy job and by pnpm db:deploy:hosted (docs/deploy.md §2.1).";

/** @param {{ processEnv: Record<string, string | undefined>, fileEnv: Record<string, string | undefined>, argv: string[] }} where @param {string} who */
export function assertDatabaseTarget({ processEnv, fileEnv, argv }, who) {
  if (blank(fileEnv.HOSTED_DEPLOY_REF) !== undefined)
    throw new Error(
      `${who}: HOSTED_DEPLOY_REF is set in .env.local. Only pnpm db:deploy:hosted sets it, for its own steps: delete that line.`,
    );
  const named = argv.map((a) =>
    a.startsWith("--") && a.includes("=") ? a.slice(a.indexOf("=") + 1) : a,
  );
  if (named.some((a) => /^[a-z][a-z0-9+.-]*:\/\//i.test(a) && !isLocalUrl(a)))
    throw new Error(
      `${who} uses the local stack only, and the command line names a database elsewhere. ${VIA_DEPLOY}`,
    );
  const url = blank(processEnv.DIRECT_URL);
  if (url === undefined) {
    const fromFile = blank(fileEnv.DIRECT_URL);
    if (fromFile !== undefined && !isLocalUrl(fromFile))
      throw new Error(
        `${who} uses the local stack only, and DIRECT_URL in .env.local points elsewhere. ${HOSTED_HOME}`,
      );
    return;
  }
  if (isLocalUrl(url)) return;
  const ref = projectRef(url);
  if (ref && processEnv.HOSTED_DEPLOY_REF === ref) return;
  throw new Error(
    `${who} uses the local stack only, and DIRECT_URL points elsewhere. ${VIA_DEPLOY}`,
  );
}

// Set by the platform (Vercel, GitHub Actions, Node), never by hand.
const platform = {
  CI: opt(z.string()),
  VERCEL_ENV: opt(z.enum(["production", "preview", "development"])),
  NEXT_PUBLIC_VERCEL_ENV: opt(z.enum(["production", "preview", "development"])),
  VERCEL_BRANCH_URL: opt(z.string()),
  VERCEL_REGION: opt(z.string()),
  NEXT_RUNTIME: opt(z.enum(["nodejs", "edge"])),
  GITHUB_REF: opt(z.string()),
};
const slug = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9_-]*$/,
    "must be a Sentry slug (lowercase, digits, - or _)",
  );

// Needed only on Vercel: locally the pilot form answers with its retry message without them.
export const VERCEL_ONLY = [
  "RESEND_API_KEY",
  "LEAD_NOTIFY_EMAIL",
  "IP_HASH_SALT",
];
// A production deployment needs these too: its links, its emails' sender, the daily job, Sentry and its maps, PostHog (docs/deploy.md §3).
export const PRODUCTION_ONLY = [
  "APP_URL",
  "APP_EMAIL_FROM",
  "CRON_SECRET",
  "SUPABASE_SECRET_KEY",
  "NEXT_PUBLIC_SENTRY_DSN",
  "SENTRY_AUTH_TOKEN",
  "SENTRY_ORG",
  "SENTRY_PROJECT",
  "NEXT_PUBLIC_POSTHOG_KEY",
];

// The app: checked by next.config.ts on every `next dev`, `next build` and `next start`.
export const appSchema = z.object({
  ...platform,
  NEXT_PUBLIC_SUPABASE_URL: req(httpUrl),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: req(
    z
      .string()
      .regex(
        /^sb_publishable_\S+$/,
        "must be a Supabase publishable key (sb_publishable_…), never the legacy anon key (eyJ…)",
      ),
  ),
  DATABASE_URL: req(verifiedPg),
  RESEND_API_KEY: opt(prefixed("re_", "a Resend API key")),
  LEAD_NOTIFY_EMAIL: opt(z.email({ error: "must be an email address" })),
  APP_EMAIL_FROM: opt(z.email({ error: "must be an email address" })),
  APP_URL: opt(httpUrl),
  IP_HASH_SALT: opt(z.string().min(32, "must be at least 32 characters")),
  ENABLE_DEV_ROUTES: opt(flag),
  PILOT_FAKE: opt(flag),
  PILOT_FAKE_LOG: opt(z.string()),
  // Off Vercel, every email of a link's code goes here, never to a real address (F2-J4).
  MAILPIT_URL: opt(
    httpUrl.refine(isLocalUrl, "must be the local stack's Mailpit"),
  ),
  NEXT_DIST_DIR: opt(z.string()),
  NEXT_PUBLIC_SENTRY_DSN: opt(
    z
      .string()
      .regex(
        /^https?:\/\/[^@\s/]+@[^\s/]+\/\d+$/,
        "must be a Sentry DSN (https://<key>@<host>/<project id>)",
      ),
  ),
  SENTRY_AUTH_TOKEN: opt(prefixed("sntrys_", "a Sentry organization token")),
  SENTRY_ORG: opt(slug),
  SENTRY_PROJECT: opt(slug),
  NEXT_PUBLIC_POSTHOG_KEY: opt(prefixed("phc_", "a PostHog project API key")),
  NEXT_PUBLIC_ANALYTICS_TEST: opt(flag),
  CRON_SECRET: opt(z.string().min(32, "must be at least 32 characters")),
  SUPABASE_SECRET_KEY: opt(
    prefixed("sb_secret_", "a Supabase secret key (sb_secret_…)"),
  ),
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
  // In .env.local: the hosted file's path when it lives outside the repo (tools/hosted/hosted.mjs).
  HOSTED_ENV_FILE: opt(z.string()),
  // Set by Git for Windows' shell; its window gives a program no terminal to type the ref in.
  MSYSTEM: opt(z.string()),
  // Only in GitHub's environment hosted-db, beside the key: the project the deploy job may reach (tools/deploy/apply.mjs).
  HOSTED_PROJECT_REF: opt(
    z.string().regex(/^[a-z0-9]{20}$/, "must be a project ref"),
  ),
  // Set only for the deploy's own steps, by pnpm db:deploy:hosted once the project ref was typed, or by GitHub's deploy job.
  HOSTED_DEPLOY_REF: opt(
    z.string().regex(/^[a-z0-9]{20}$/, "must be a project ref"),
  ),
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
  AUTH_SHOTS_OF: opt(z.string()),
  MAILPIT_URL: opt(httpUrl),
  TEST_ADMIN_URL: opt(localPg),
  TEST_DATABASE_URL: opt(localPg),
  DATABASE_URL: opt(pgUrl),
});

/** @param {Record<string, string | undefined>} [source] */
export function appEnv(source = process.env) {
  const extra = [];
  const production = source.VERCEL_ENV === "production";
  for (const test of ["NEXT_PUBLIC_ANALYTICS_TEST"])
    if (source[test] === "1" && production)
      extra.push(`  ${test}: not allowed when VERCEL_ENV=production`);
  // Previews share production's database: the fakes' public salt would seal their cookies.
  if (source.PILOT_FAKE === "1" && source.VERCEL_ENV)
    extra.push("  PILOT_FAKE: not allowed on Vercel");
  // A production build stops here instead of shipping without them; previews and this machine never need them.
  if (production) {
    for (const key of PRODUCTION_ONLY)
      if (blank(source[key]) === undefined)
        extra.push(`  ${key}: missing, and Vercel Production needs it`);
    if (source.NEXT_PUBLIC_VERCEL_ENV !== "production")
      extra.push(
        '  NEXT_PUBLIC_VERCEL_ENV: must be "production" on a production build: keep Settings → Environment Variables → "Automatically expose System Environment Variables" on',
      );
  }
  return parseEnv(
    appSchema,
    "app",
    source.VERCEL_ENV ? VERCEL_ONLY : [],
    source,
    extra,
  );
}

/** One message for every problem. @template {z.ZodType} S @param {S} schema @param {string} context @param {string[]} [keys] @param {Record<string, string | undefined>} [source] @param {string[]} [extra] @returns {z.infer<S>} */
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
      `Missing or malformed environment variables (${context}):\n${[...new Set(problems)].join("\n")}\nSee docs/deploy.md §3.`,
    );
  return r.data;
}
