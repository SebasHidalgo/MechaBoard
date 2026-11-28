import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  DEPLOY_STEPS,
  deployHosted,
  hostedFile,
  openHosted,
  resolveHosted,
} from "../../tools/hosted/hosted.mjs";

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

  it("runs db:deploy's four steps against the project it named", async () => {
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
  it.each([["--rolledback", "x"], ["--apply"], ["--rolled-back"]])(
    "anything but --rolled-back <migration> runs nothing: %s",
    (...args) => {
      const r = spawn("tools/hosted/deploy.mjs", args);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/Usage: pnpm db:deploy:hosted/);
    },
  );
});
