import { afterEach, describe, expect, it, vi } from "vitest";
import { appEnv, parseEnv, testSchema } from "@/lib/env.mjs";

const base = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:25321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_sample",
  DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/db",
};
const vercel = {
  ...base,
  RESEND_API_KEY: "re_sample",
  LEAD_NOTIFY_EMAIL: "nandu@mechaboard.test",
  IP_HASH_SALT: "x".repeat(64),
};
// Everything a production deployment needs (docs/deploy.md §3).
const production: Record<string, string> = {
  ...vercel,
  VERCEL_ENV: "production",
  NEXT_PUBLIC_VERCEL_ENV: "production",
  APP_URL: "https://www.mechaboard.com",
  APP_EMAIL_FROM: "no-responder@mechaboard.com",
  CRON_SECRET: "c".repeat(64),
  SUPABASE_SECRET_KEY: "sb_secret_sample",
  NEXT_PUBLIC_SENTRY_DSN: "https://key@o1.ingest.us.sentry.io/2",
  SENTRY_AUTH_TOKEN: "sntrys_sample",
  SENTRY_ORG: "mechaboard",
  SENTRY_PROJECT: "mechaboard",
  NEXT_PUBLIC_POSTHOG_KEY: "phc_sample",
};
const without = (env: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(env).filter(([k]) => k !== key));

describe("app environment", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("next.config.ts stops the build with the list of problems", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("DATABASE_URL", "mysql://nope");
    vi.resetModules();
    await expect(import("../../next.config")).rejects.toThrow(
      /NEXT_PUBLIC_SUPABASE_URL: missing\n {2}.*\n?.*DATABASE_URL: must be a postgresql:\/\/ URL/s,
    );
  });

  it("needs only Supabase and the database locally", () => {
    expect(appEnv(base).DATABASE_URL).toBe(base.DATABASE_URL);
  });

  it("refuses a hosted DATABASE_URL that asks for less than verified TLS", () => {
    const hosted =
      "postgresql://u:p@aws-0-us-west-2.pooler.supabase.com:6543/postgres";
    expect(() =>
      appEnv({ ...base, DATABASE_URL: `${hosted}?sslmode=disable` }),
    ).toThrow(/DATABASE_URL: .*verifies/);
    expect(
      appEnv({ ...base, DATABASE_URL: `${hosted}?sslmode=verify-full` })
        .DATABASE_URL,
    ).toBe(`${hosted}?sslmode=verify-full`);
  });

  it("needs the pilot form's email and salt on Vercel", () => {
    expect(() => appEnv({ ...base, VERCEL_ENV: "preview" })).toThrow(
      /RESEND_API_KEY: missing\n {2}LEAD_NOTIFY_EMAIL: missing\n {2}IP_HASH_SALT: missing/,
    );
    expect(appEnv(production)).toBeDefined();
  });

  it.each([
    "APP_URL",
    "APP_EMAIL_FROM",
    "CRON_SECRET",
    "SUPABASE_SECRET_KEY",
    "NEXT_PUBLIC_SENTRY_DSN",
    "SENTRY_AUTH_TOKEN",
    "SENTRY_ORG",
    "SENTRY_PROJECT",
    "NEXT_PUBLIC_POSTHOG_KEY",
  ])(
    "a production build stops without %s, and says Production needs it",
    (key) => {
      expect(() => appEnv(without(production, key))).toThrow(
        new RegExp(`${key}: missing, and Vercel Production needs it`),
      );
    },
  );

  it("a production build stops when the browser would not know it is production", () => {
    expect(() => appEnv(without(production, "NEXT_PUBLIC_VERCEL_ENV"))).toThrow(
      /NEXT_PUBLIC_VERCEL_ENV: must be "production"/,
    );
  });

  it("previews and local builds need none of production's variables", () => {
    expect(appEnv({ ...vercel, VERCEL_ENV: "preview" })).toBeDefined();
    expect(appEnv(base)).toBeDefined();
  });

  it("next.config.ts stops a Vercel production build that lacks the job's secret", async () => {
    for (const [k, v] of Object.entries(without(production, "CRON_SECRET")))
      vi.stubEnv(k, v);
    vi.stubEnv("CRON_SECRET", "");
    vi.resetModules();
    await expect(import("../../next.config")).rejects.toThrow(
      /CRON_SECRET: missing, and Vercel Production needs it/,
    );
  });

  it.each(["NEXT_PUBLIC_ANALYTICS_TEST"])(
    "refuses the e2e switch %s on a production deploy, allows it elsewhere",
    (test) => {
      const hook = { ...vercel, [test]: "1" };
      expect(() => appEnv({ ...hook, VERCEL_ENV: "production" })).toThrow(
        new RegExp(`${test}: not allowed`),
      );
      expect(appEnv({ ...hook, VERCEL_ENV: "preview" })).toBeDefined();
      expect(appEnv({ ...base, [test]: "1" })).toBeDefined();
    },
  );

  // Previews run on production's database, so a preview with the fakes would sign with the public test salt.
  it.each(["production", "preview", "development"])(
    "refuses the e2e fake PILOT_FAKE on a Vercel %s deploy, allows it off Vercel",
    (VERCEL_ENV) => {
      expect(() =>
        appEnv({ ...production, VERCEL_ENV, PILOT_FAKE: "1" }),
      ).toThrow(/PILOT_FAKE: not allowed on Vercel/);
      expect(appEnv({ ...base, PILOT_FAKE: "1" })).toBeDefined();
    },
  );

  it("takes a PostHog project key only", () => {
    expect(() =>
      appEnv({ ...base, NEXT_PUBLIC_POSTHOG_KEY: "phx_personal" }),
    ).toThrow(/must be a PostHog project API key/);
    expect(appEnv({ ...base, NEXT_PUBLIC_POSTHOG_KEY: "phc_x" })).toBeDefined();
  });

  it("rejects malformed values with a reason", () => {
    expect(() =>
      appEnv({ ...base, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "secret" }),
    ).toThrow(/must be a Supabase publishable key/);
  });

  it("refuses Supabase's legacy anon key: it stops working once the legacy API keys are disabled", () => {
    const legacy = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.sig";
    expect(() =>
      appEnv({ ...base, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: legacy }),
    ).toThrow(
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: must be a Supabase publishable key/,
    );
  });
});

describe("test environment", () => {
  it.each([
    "postgresql://u:p@db.example.com:5432/t",
    "postgresql://u:p@127.0.0.1:5432/t?host=db.example.com",
    "postgresql://u:p@localhost:5432/t?hostaddr=10.0.0.5",
  ])("refuses a test database that is not local: %s", (url) =>
    expect(() =>
      parseEnv(testSchema, "tests", [], { TEST_DATABASE_URL: url }),
    ).toThrow(/TEST_DATABASE_URL: must point to a local Postgres/),
  );
});
