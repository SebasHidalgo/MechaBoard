import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertLocalOrConfirmedHosted,
  assertLocalStack,
  isLocalUrl,
  projectRef,
} from "@/lib/env.mjs";

// Nothing reaches the hosted project by default: every script, test and local server takes the
// local stack only, and only pnpm db:deploy:hosted (after a typed confirmation) names the hosted
// database. A hosted-looking URL here ends in .invalid, so a refusal that failed would still reach
// nothing real.
const REF = "abcdefghijklmnopqrst";
const HOSTED_DB = `postgresql://postgres.${REF}:secret@aws-0-us-west-2.pooler.supabase.invalid:5432/postgres`;
const HOSTED_AUTH = `https://${REF}.supabase.invalid`;
const LOCAL_DB = "postgresql://postgres:postgres@127.0.0.1:41322/postgres";
const LOCAL_AUTH = "http://127.0.0.1:41321";

describe("what counts as local", () => {
  it.each([
    [LOCAL_DB, true],
    ["postgresql://u:p@localhost:5432/db", true],
    [LOCAL_AUTH, true],
    [HOSTED_DB, false],
    [HOSTED_AUTH, false],
    // pg takes the host from ?host= over the URL's own.
    [`${LOCAL_DB}?host=db.${REF}.supabase.invalid`, false],
    [`${LOCAL_DB}?hostaddr=10.0.0.1`, false],
    ["not a url", false],
  ])("%s → %s", (url, local) => {
    expect(isLocalUrl(url)).toBe(local);
  });

  it("reads the project ref from the pooler's user or the direct host", () => {
    expect(projectRef(HOSTED_DB)).toBe(REF);
    expect(
      projectRef(`postgresql://postgres:x@db.${REF}.supabase.co:5432/postgres`),
    ).toBe(REF);
    expect(projectRef(LOCAL_DB)).toBeNull();
  });
});

describe("the local stack only", () => {
  it.each(["DATABASE_URL", "DIRECT_URL", "NEXT_PUBLIC_SUPABASE_URL"])(
    "refuses %s pointing to the hosted project",
    (key) => {
      const source = {
        DATABASE_URL: LOCAL_DB,
        DIRECT_URL: LOCAL_DB,
        NEXT_PUBLIC_SUPABASE_URL: LOCAL_AUTH,
        [key]: key.startsWith("NEXT") ? HOSTED_AUTH : HOSTED_DB,
      };
      expect(() => assertLocalStack(source, "pnpm dev")).toThrow(
        new RegExp(`pnpm dev uses the local stack only.*${key}`),
      );
    },
  );

  it("takes the local stack", () => {
    expect(() =>
      assertLocalStack(
        { DATABASE_URL: LOCAL_DB, NEXT_PUBLIC_SUPABASE_URL: LOCAL_AUTH },
        "pnpm dev",
      ),
    ).not.toThrow();
  });

  it("a migration or a check: the hosted database only when pnpm db:deploy:hosted named it", () => {
    expect(() =>
      assertLocalOrConfirmedHosted({ DIRECT_URL: HOSTED_DB }, "prisma"),
    ).toThrow(/prisma uses the local stack only.*db:deploy:hosted/);
    expect(() =>
      assertLocalOrConfirmedHosted(
        { DIRECT_URL: HOSTED_DB, HOSTED_DEPLOY_REF: "another0000000000000" },
        "prisma",
      ),
    ).toThrow(/local stack only/);
    expect(() =>
      assertLocalOrConfirmedHosted(
        { DIRECT_URL: HOSTED_DB, HOSTED_DEPLOY_REF: REF },
        "prisma",
      ),
    ).not.toThrow();
    expect(() =>
      assertLocalOrConfirmedHosted({ DIRECT_URL: LOCAL_DB }, "prisma"),
    ).not.toThrow();
  });
});

describe("next.config.ts", () => {
  afterEach(() => vi.unstubAllEnvs());
  const load = async (env: Record<string, string>) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.resetModules();
    return (await import("../../next.config")).default as (
      phase: string,
    ) => unknown;
  };
  const local = {
    DATABASE_URL: LOCAL_DB,
    DIRECT_URL: "",
    NEXT_PUBLIC_SUPABASE_URL: LOCAL_AUTH,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_sample",
    VERCEL_ENV: "",
  };

  it.each([
    "phase-development-server",
    "phase-production-build",
    "phase-production-server",
  ])("%s on this machine refuses the hosted database", async (phase) => {
    const config = await load({ ...local, DATABASE_URL: HOSTED_DB });
    expect(() => config(phase)).toThrow(/local stack only.*DATABASE_URL/);
  });

  it("pnpm dev refuses the hosted Auth too", async () => {
    const config = await load({
      ...local,
      NEXT_PUBLIC_SUPABASE_URL: HOSTED_AUTH,
    });
    expect(() => config("phase-development-server")).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL/,
    );
  });

  it("on Vercel, a build and its server use the hosted project", async () => {
    const config = await load({
      ...local,
      VERCEL_ENV: "preview",
      DATABASE_URL: HOSTED_DB,
      NEXT_PUBLIC_SUPABASE_URL: HOSTED_AUTH,
      RESEND_API_KEY: "re_sample",
      LEAD_NOTIFY_EMAIL: "nandu@mechaboard.test",
      IP_HASH_SALT: "x".repeat(64),
    });
    expect(() => config("phase-production-build")).not.toThrow();
    // Never pnpm dev, even with VERCEL_ENV set by hand.
    expect(() => config("phase-development-server")).toThrow(/local stack/);
  });
});

// The scripts, run as they are run: each refuses before it connects.
const run = (cmd: string, args: string[], env: Record<string, string>) => {
  try {
    execFileSync(cmd, args, {
      env: { ...process.env, ...env },
      stdio: "pipe",
      encoding: "utf8",
      shell: process.platform === "win32",
      timeout: 60_000,
    });
    return { status: 0, out: "" };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { status: err.status, out: `${err.stdout}${err.stderr}` };
  }
};

describe("the database scripts", () => {
  it.each([
    ["prisma migrate deploy", "pnpm", ["exec", "prisma", "migrate", "deploy"]],
    ["pnpm db:bootstrap", "pnpm", ["db:bootstrap"]],
    ["pnpm db:check-rls", "pnpm", ["db:check-rls"]],
    ["pnpm db:seed", "pnpm", ["db:seed"]],
  ])(
    "%s refuses the hosted database",
    (_, cmd, args) => {
      const r = run(cmd, args, {
        DIRECT_URL: HOSTED_DB,
        HOSTED_DEPLOY_REF: "",
      });
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/uses the local stack only/);
    },
    90_000,
  );

  it("prisma generate, which reaches no database, still runs", () => {
    const r = run("pnpm", ["exec", "prisma", "validate"], {
      DIRECT_URL: HOSTED_DB,
      HOSTED_DEPLOY_REF: "",
    });
    expect(r.out).not.toMatch(/local stack only/);
    expect(r.status).toBe(0);
  }, 90_000);
});

describe("the e2e server", () => {
  it("gets the local stack's addresses, whatever .env.local holds", async () => {
    const config = (await import("../../playwright.config")).default;
    const servers = [config.webServer].flat();
    for (const s of servers)
      expect(() =>
        assertLocalStack(s!.env as Record<string, string>, "pnpm e2e"),
      ).not.toThrow();
    expect(servers[0]!.env).toMatchObject({
      DATABASE_URL: expect.stringMatching(/@127\.0\.0\.1:/),
      NEXT_PUBLIC_SUPABASE_URL: expect.stringMatching(
        /^http:\/\/127\.0\.0\.1:/,
      ),
    });
  });
});
