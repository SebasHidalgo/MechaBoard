import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { SUPABASE_CA } from "../../src/lib/supabase-ca.mjs";
import {
  DEPLOY_STEPS,
  deployHosted,
  hostedClient,
  hostedFile,
  openHosted,
  resolveHosted,
  runtimePasswordHosted,
} from "../../tools/hosted/hosted.mjs";
import {
  pooledRuntimeUrl,
  scramVerifier,
} from "../../tools/db/runtime-role.mjs";

// The hosted project's values live in .env.hosted, read by one module only, and only after a person
// typed the project ref at a terminal. These tests use a file of their own, with a .invalid host.
const REF = "abcdefghijklmnopqrst";
const dir = mkdtempSync(join(tmpdir(), "mechaboard-hosted-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string, text: string) => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};
const HOSTED = file(
  "hosted",
  `DIRECT_URL=postgresql://postgres.${REF}:secret@aws-0-us-west-2.pooler.supabase.invalid:5432/postgres\nSUPABASE_ACCESS_TOKEN=sbp_sample\n`,
);
const at = (path: string, typed = REF) => ({
  file: path,
  needs: ["DIRECT_URL"],
  what: "pnpm db:deploy:hosted",
  isTTY: true,
  ask: async () => typed,
});

describe("opening the hosted project", () => {
  it("needs a person at a terminal, before it reads anything", async () => {
    await expect(
      openHosted({ ...at(join(dir, "nowhere")), isTTY: false }),
    ).rejects.toThrow(/person types its project ref at a terminal/);
  });

  it("under Git Bash, which gives it no terminal, says to use PowerShell", async () => {
    await expect(
      openHosted({ ...at(join(dir, "nowhere")), isTTY: false, gitBash: true }),
    ).rejects.toThrow(/Git Bash.*run it from PowerShell/);
    await expect(
      openHosted({ ...at(join(dir, "nowhere")), isTTY: false, gitBash: false }),
    ).rejects.not.toThrow(/PowerShell/);
  });

  it("needs the file", async () => {
    await expect(openHosted(at(join(dir, "nowhere")))).rejects.toThrow(
      /does not exist/,
    );
  });

  it("needs what the command uses", async () => {
    await expect(
      openHosted({
        ...at(HOSTED),
        needs: ["DIRECT_URL", "GOOGLE_OAUTH_CLIENT_SECRET"],
      }),
    ).rejects.toThrow(/lacks GOOGLE_OAUTH_CLIENT_SECRET/);
  });

  it("refuses a file that names no Supabase project", async () => {
    const local = file(
      "local",
      "DIRECT_URL=postgresql://postgres:postgres@127.0.0.1:41322/postgres\n",
    );
    await expect(openHosted(at(local))).rejects.toThrow(
      /not a Supabase project's database/,
    );
  });

  it("refuses a ref that is not the project's", async () => {
    await expect(
      openHosted(at(HOSTED, "otherref000000000000")),
    ).rejects.toThrow(/Nothing was run/);
  });

  it("opens it once the project ref is typed", async () => {
    const opened = await openHosted(at(HOSTED, ` ${REF} `));
    expect(opened.ref).toBe(REF);
    expect(opened.env.DIRECT_URL).toContain(REF);
  });
});

describe("where the hosted file is", () => {
  const root = resolve(dir, "repo");
  it("is .env.hosted at the repo's root by default", () => {
    expect(hostedFile({}, root)).toBe(join(root, ".env.hosted"));
    expect(hostedFile({ HOSTED_ENV_FILE: " " }, root)).toBe(
      join(root, ".env.hosted"),
    );
  });

  it("is the file HOSTED_ENV_FILE in .env.local names, outside the repo", () => {
    const outside = join(dir, "secrets", ".env.hosted");
    expect(hostedFile({ HOSTED_ENV_FILE: outside }, root)).toBe(outside);
    expect(
      hostedFile({ HOSTED_ENV_FILE: "../secrets/.env.hosted" }, root),
    ).toBe(join(dir, "secrets", ".env.hosted"));
  });

  it("is never another file inside the repo, which could be committed", () => {
    for (const named of [
      "config/.env.hosted",
      join(root, "x", ".env.hosted"),
      "..hosted/.env.hosted",
    ])
      expect(() => hostedFile({ HOSTED_ENV_FILE: named }, root)).toThrow(
        /outside the repo/,
      );
  });

  // Every guard (the deny rules, the hook) knows the file by its name.
  it("keeps its name wherever it lives", () => {
    for (const named of [join(dir, "secrets", "mechaboard.env"), "../x.env"])
      expect(() => hostedFile({ HOSTED_ENV_FILE: named }, root)).toThrow(
        /named \.env\.hosted/,
      );
  });
});

describe("pnpm db:deploy:hosted", () => {
  it("runs nothing when the ref is wrong", async () => {
    const run = vi.fn();
    await expect(deployHosted({ ...at(HOSTED, "nope"), run })).rejects.toThrow(
      /Nothing was run/,
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("runs db:deploy's five steps against the project it named", async () => {
    const run = vi.fn();
    await deployHosted({ ...at(HOSTED), run });
    expect(run.mock.calls.map((c) => [c[0], c[1]])).toEqual(DEPLOY_STEPS);
    for (const call of run.mock.calls)
      expect(call[2]).toEqual({
        DIRECT_URL: expect.stringContaining(REF),
        HOSTED_DEPLOY_REF: REF,
      });
  });
});

describe("pnpm db:deploy:hosted --rolled-back <migration>", () => {
  const migration = "20261128100000_invitation_rules";
  it("marks that one migration rolled back, and runs nothing else", async () => {
    const run = vi.fn();
    await resolveHosted(migration, { ...at(HOSTED), run });
    expect(run.mock.calls).toEqual([
      [
        "pnpm",
        ["exec", "prisma", "migrate", "resolve", "--rolled-back", migration],
        { DIRECT_URL: expect.stringContaining(REF), HOSTED_DEPLOY_REF: REF },
      ],
    ]);
  });

  it("runs nothing when the ref is wrong", async () => {
    const run = vi.fn();
    await expect(
      resolveHosted(migration, { ...at(HOSTED, "nope"), run }),
    ).rejects.toThrow(/Nothing was run/);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses a name that is not one of the migrations, before asking", async () => {
    const run = vi.fn();
    const ask = vi.fn();
    for (const name of ["", "20991231000000_nope", "../x", `${migration}/..`])
      await expect(
        resolveHosted(name, { ...at(HOSTED), ask, run }),
      ).rejects.toThrow(/No migration named/);
    expect(ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

// A new password for the runtime role: set as its SCRAM verifier, never the password itself, and the
// app's DATABASE_URL shown once, in the terminal. A fake database: nothing leaves this machine.
describe("pnpm db:deploy:hosted --runtime-password", () => {
  const POOLED = file(
    "pooled",
    `DIRECT_URL=postgresql://postgres.${REF}:secret@aws-0-us-west-2.pooler.supabase.com:5432/postgres\n`,
  );
  const fake = ({ role = true, logsIn = (): boolean => true } = {}) => {
    const ran: { url: string; sql: string }[] = [];
    const connect = (url: string) => ({
      connect: async () => {
        if (url.includes("mechaboard_runtime") && !logsIn())
          throw Object.assign(new Error("password authentication failed"), {
            code: "28P01",
          });
      },
      query: async (sql: string) => {
        ran.push({ url, sql });
        if (/pg_roles/.test(sql)) return { rowCount: role ? 1 : 0, rows: [] };
        if (/current_user/.test(sql))
          return { rowCount: 1, rows: [{ who: "mechaboard_runtime" }] };
        return { rowCount: 0, rows: [] };
      },
      end: async () => {},
    });
    return { ran, connect };
  };
  const run = (path: string, db: ReturnType<typeof fake>, typed = REF) => {
    const lines: string[] = [];
    const pauses: number[] = [];
    const done = runtimePasswordHosted({
      ...at(path, typed),
      connect: db.connect as never,
      print: (l: string) => lines.push(l),
      pause: async (ms: number) => void pauses.push(ms),
    });
    return { lines, pauses, done };
  };

  it("changes nothing when the ref is wrong", async () => {
    const db = fake();
    await expect(run(POOLED, db, "nope").done).rejects.toThrow(
      /Nothing was run/,
    );
    expect(db.ran).toEqual([]);
  });

  it("sets the password's SCRAM verifier, as the owner, and shows the app's DATABASE_URL once", async () => {
    const db = fake();
    const { lines, done } = run(POOLED, db);
    await done;
    const text = lines.join("\n");
    const url = text.match(/postgresql:\/\/\S+/)![0];
    const u = new URL(url);
    expect(u.username).toBe(`mechaboard_runtime.${REF}`);
    expect([u.hostname, u.port, u.pathname]).toEqual([
      "aws-0-us-west-2.pooler.supabase.com",
      "6543",
      "/postgres",
    ]);
    const password = u.password;
    expect(text.split(password)).toHaveLength(2);
    const alter = db.ran.find((r) => /ALTER ROLE/.test(r.sql))!;
    expect(new URL(alter.url).username).toBe(`postgres.${REF}`);
    expect(alter.sql).not.toContain(password);
    const [, iterations, salt, stored] = alter.sql.match(
      /SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):/,
    )!;
    expect(
      scramVerifier(password, Buffer.from(salt, "base64"), Number(iterations)),
    ).toContain(`$${stored}:`);
    // Then it logs in with it, through the transaction pooler, as the app will.
    expect(db.ran).toContainEqual({
      url,
      sql: "SELECT current_user AS who",
    });
    expect(text).toMatch(/pooler took it/);
  });

  // Supabase bans an address after repeated failed logins (DIRECT_URL's too): few tries, far apart,
  // the first only once the pooler had time to see the new password.
  it("says so when the pooler does not take it yet, after a few tries far apart", async () => {
    let tries = 0;
    const db = fake({ logsIn: () => (tries++, false) });
    const { lines, pauses, done } = run(POOLED, db);
    await expect(done).rejects.toThrow(/did not accept it yet.*Network bans/s);
    expect(tries).toBe(3);
    expect(pauses).toEqual([15_000, 15_000, 15_000]);
    expect(lines.join("\n")).toMatch(/postgresql:\/\/mechaboard_runtime\./);
  });

  it("names the database DIRECT_URL names", () => {
    expect(
      pooledRuntimeUrl(
        `postgresql://postgres.${REF}:x@aws-0-us-west-2.pooler.supabase.com:5432/otra`,
        REF,
        "pw",
      ),
    ).toBe(
      `postgresql://mechaboard_runtime.${REF}:pw@aws-0-us-west-2.pooler.supabase.com:6543/otra?sslmode=verify-full`,
    );
  });

  // The owner's connection and the pooler's check, as the app's: verified TLS (docs/deploy.md §5).
  it("connects over TLS that verifies Supabase's roots and the host name", () => {
    const c = hostedClient(
      `postgresql://postgres.${REF}:pw@aws-0-us-west-2.pooler.supabase.com:5432/postgres`,
    ) as unknown as { ssl: { ca: string; rejectUnauthorized: boolean } };
    expect(c.ssl).toMatchObject({ ca: SUPABASE_CA, rejectUnauthorized: true });
  });

  it("off Supabase's session pooler, gives the user and the password for the dashboard's address", async () => {
    const db = fake();
    const { lines, done } = run(HOSTED, db);
    await done;
    const text = lines.join("\n");
    expect(text).toContain(`mechaboard_runtime.${REF}`);
    expect(text).not.toMatch(/postgresql:\/\//);
  });

  it("refuses a database without the runtime role, changing nothing", async () => {
    const db = fake({ role: false });
    await expect(run(POOLED, db).done).rejects.toThrow(/does not exist yet/);
    expect(db.ran.some((r) => /ALTER ROLE/.test(r.sql))).toBe(false);
  });
});

// The two commands, run as they are: without a terminal they refuse before reading the file.
const spawn = (script: string, args: string[] = []) => {
  try {
    execFileSync("node", [script, ...args], {
      stdio: "pipe",
      encoding: "utf8",
    });
    return { status: 0, out: "" };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { status: err.status, out: `${err.stdout}${err.stderr}` };
  }
};

describe("the hosted commands without a terminal", () => {
  it.each(["tools/hosted/deploy.mjs", "tools/auth/sync.mjs"])(
    "%s refuses",
    (script) => {
      const r = spawn(script);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/person types its project ref at a terminal/);
    },
  );
});

describe("pnpm db:deploy:hosted's arguments", () => {
  it.each([
    ["--rolledback", "x"],
    ["--apply"],
    ["--rolled-back"],
    ["--runtime-password", "x"],
  ])(
    "anything but --rolled-back <migration> or --runtime-password runs nothing: %s",
    (...args) => {
      const r = spawn("tools/hosted/deploy.mjs", args);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/Usage: pnpm db:deploy:hosted/);
    },
  );
});
