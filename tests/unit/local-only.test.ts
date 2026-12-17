import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { command } from "../../tools/pnpm.mjs";
import {
  assertDatabaseTarget,
  assertLocalStack,
  isLocalUrl,
  projectRef,
} from "@/lib/env.mjs";
import { onVercel } from "../../tools/env/files.mjs";

// Hosted-looking URLs end in .invalid: a refusal that failed would still reach nothing real.
const REF = "abcdefghijklmnopqrst";
const HOSTED_DB = `postgresql://postgres.${REF}:secret@aws-0-us-west-2.pooler.supabase.invalid:5432/postgres`;
const HOSTED_AUTH = `https://${REF}.supabase.invalid`;
const LOCAL_DB = "postgresql://postgres:postgres@127.0.0.1:25322/postgres";
const LOCAL_AUTH = "http://127.0.0.1:25321";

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
});

type Env = Record<string, string | undefined>;

// The hosted database only from pnpm db:deploy:hosted's own steps, never from .env.local or the command line.
describe("where a database command goes", () => {
  const go =
    ({
      processEnv = {},
      fileEnv = {},
      argv = [],
    }: {
      processEnv?: Env;
      fileEnv?: Env;
      argv?: string[];
    }) =>
    () =>
      assertDatabaseTarget({ processEnv, fileEnv, argv }, "prisma");

  it("the deploy's steps: the hosted database with its ref, both from the deploy", () => {
    const deploy = { DIRECT_URL: HOSTED_DB, HOSTED_DEPLOY_REF: REF };
    expect(go({ processEnv: deploy })).not.toThrow();
    expect(
      go({ processEnv: deploy, fileEnv: { DIRECT_URL: LOCAL_DB } }),
    ).not.toThrow();
  });

  it("refuses the hosted database without its ref, or with another", () => {
    expect(go({ processEnv: { DIRECT_URL: HOSTED_DB } })).toThrow(
      /prisma uses the local stack only.*db:deploy:hosted/,
    );
    expect(
      go({
        processEnv: {
          DIRECT_URL: HOSTED_DB,
          HOSTED_DEPLOY_REF: "another0000000000000",
        },
      }),
    ).toThrow(/local stack only/);
  });

  it("refuses HOSTED_DEPLOY_REF written in .env.local", () => {
    expect(
      go({ fileEnv: { DIRECT_URL: HOSTED_DB, HOSTED_DEPLOY_REF: REF } }),
    ).toThrow(/HOSTED_DEPLOY_REF.*\.env\.local/);
    expect(
      go({
        processEnv: { DIRECT_URL: LOCAL_DB },
        fileEnv: { HOSTED_DEPLOY_REF: REF },
      }),
    ).toThrow(/HOSTED_DEPLOY_REF.*\.env\.local/);
  });

  it("refuses the hosted database from .env.local, even with its ref given", () => {
    expect(
      go({
        processEnv: { HOSTED_DEPLOY_REF: REF },
        fileEnv: { DIRECT_URL: HOSTED_DB },
      }),
    ).toThrow(/local stack only.*\.env\.local/);
  });

  it.each([
    [["--url", HOSTED_DB]],
    [[`--url=${HOSTED_DB}`]],
    [["--from-url", HOSTED_DB]],
    [[`--to-url=${HOSTED_DB}`]],
    [["--shadow-database-url", HOSTED_DB]],
  ])("refuses a database elsewhere on the command line: %j", (argv) => {
    expect(go({ processEnv: { DIRECT_URL: LOCAL_DB }, argv })).toThrow(
      /local stack only.*command line/,
    );
    // Not even during the deploy: its steps never pass one.
    expect(
      go({
        processEnv: { DIRECT_URL: HOSTED_DB, HOSTED_DEPLOY_REF: REF },
        argv,
      }),
    ).toThrow(/command line/);
  });

  it("takes the local stack from either place, and on the command line", () => {
    expect(go({ fileEnv: { DIRECT_URL: LOCAL_DB } })).not.toThrow();
    expect(
      go({
        processEnv: { DIRECT_URL: LOCAL_DB },
        fileEnv: { DIRECT_URL: HOSTED_DB },
      }),
    ).not.toThrow();
    expect(go({ argv: ["db", "execute", "--url", LOCAL_DB] })).not.toThrow();
    expect(go({})).not.toThrow();
  });
});

// Vercel's own VERCEL_ENV, never one pulled into a local env file (vercel env pull writes it).
describe("on Vercel", () => {
  it.each([
    [{ VERCEL_ENV: "preview" }, [], true],
    [{ VERCEL_ENV: "production" }, [{ APP_URL: "x" }], true],
    [{}, [], false],
    [{ VERCEL_ENV: "development" }, [{ VERCEL_ENV: "development" }], false],
    [{ VERCEL_ENV: "preview" }, [{}, { VERCEL: "1" }], false],
  ])("%j with files %j → %s", (env, files, expected) => {
    expect(onVercel(env, files)).toBe(expected);
  });
});

describe("next.config.ts", () => {
  // The env files next.config.ts reads are this folder's, never the real .env.local.
  let dir = "";
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });
  const load = async (
    env: Record<string, string>,
    files: Record<string, string> = {},
  ) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    dir = mkdtempSync(join(tmpdir(), "mechaboard-next-config-"));
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(dir, name), text);
    vi.spyOn(process, "cwd").mockReturnValue(dir);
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

  it("a VERCEL_ENV pulled into .env.local is not Vercel", async () => {
    const config = await load(
      {
        ...local,
        VERCEL_ENV: "development",
        DATABASE_URL: HOSTED_DB,
        NEXT_PUBLIC_SUPABASE_URL: HOSTED_AUTH,
        RESEND_API_KEY: "re_sample",
        LEAD_NOTIFY_EMAIL: "nandu@mechaboard.test",
        IP_HASH_SALT: "x".repeat(64),
      },
      { ".env.local": 'VERCEL="1"\nVERCEL_ENV="development"\n' },
    );
    for (const phase of ["phase-production-build", "phase-production-server"])
      expect(() => config(phase)).toThrow(/local stack only/);
  });
});

// The scripts, run as they are run: each refuses before it connects.
const run = (
  cmd: string,
  args: string[],
  env: Record<string, string>,
  cwd = process.cwd(),
) => {
  try {
    execFileSync(...command(cmd, args), {
      cwd,
      env: { ...process.env, ...env },
      stdio: "pipe",
      encoding: "utf8",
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
    ["the migrations' step", "node", ["tools/db/migrate.mjs"]],
    ["pnpm db:bootstrap", "pnpm", ["db:bootstrap"]],
    ["pnpm db:catalog", "pnpm", ["db:catalog"]],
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

  it("prisma refuses a database elsewhere given with --url", () => {
    const r = run(
      "pnpm",
      [
        "exec",
        "prisma",
        "db",
        "execute",
        "--url",
        HOSTED_DB,
        "--file",
        "prisma/sql/lockdown.sql",
      ],
      { DIRECT_URL: LOCAL_DB, HOSTED_DEPLOY_REF: "" },
    );
    expect(r.status).not.toBe(0);
    expect(r.out).toMatch(/uses the local stack only.*command line/);
  }, 90_000);

  // A .env.local that holds the hosted database and its ref: the scripts read it from where they run.
  describe("with the ref written in .env.local", () => {
    let dir = "";
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const inFolder = (cmd: string, args: string[]) => {
      dir = mkdtempSync(join(tmpdir(), "mechaboard-env-local-"));
      writeFileSync(
        join(dir, ".env.local"),
        `DIRECT_URL="${HOSTED_DB}"\nHOSTED_DEPLOY_REF=${REF}\n`,
      );
      return run(cmd, args, { DIRECT_URL: "", HOSTED_DEPLOY_REF: "" }, dir);
    };
    const repo = (path: string) => join(process.cwd(), path);

    it("prisma refuses it", () => {
      const r = inFolder("node", [
        repo("node_modules/prisma/build/index.js"),
        "db",
        "execute",
        "--config",
        repo("prisma.config.ts"),
        "--file",
        repo("prisma/sql/lockdown.sql"),
      ]);
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/HOSTED_DEPLOY_REF.*\.env\.local/);
    }, 90_000);

    it("db:check-rls refuses it", () => {
      const r = inFolder("node", [repo("tools/db/check-rls.mjs")]);
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/HOSTED_DEPLOY_REF.*\.env\.local/);
    }, 90_000);

    it("db:catalog refuses it", () => {
      const r = inFolder("node", [repo("tools/db/catalog.mjs")]);
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/HOSTED_DEPLOY_REF.*\.env\.local/);
    }, 90_000);
  });

  it("prisma validate, which reaches no database, still runs", () => {
    const r = run("pnpm", ["exec", "prisma", "validate"], {
      DIRECT_URL: HOSTED_DB,
      HOSTED_DEPLOY_REF: "",
    });
    expect(r.out).not.toMatch(/local stack only/);
    expect(r.status).toBe(0);
  }, 90_000);

  // generate runs on every install, Vercel's too: on a copy of the schema, so the real client stays.
  it("prisma generate, which reaches no database, still runs", () => {
    const dir = mkdtempSync(join(tmpdir(), "mechaboard-generate-"));
    try {
      const schema = join(dir, "schema.prisma");
      writeFileSync(
        schema,
        'generator client {\n  provider = "prisma-client"\n  output   = "./client"\n}\n\ndatasource db {\n  provider = "postgresql"\n}\n\nmodel Probe {\n  id Int @id\n}\n',
      );
      const r = run(
        "pnpm",
        ["exec", "prisma", "generate", "--schema", schema],
        { DIRECT_URL: HOSTED_DB, HOSTED_DEPLOY_REF: "" },
      );
      expect(r.out).not.toMatch(/local stack only/);
      expect(r.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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
