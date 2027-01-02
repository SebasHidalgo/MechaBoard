import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { DEPLOY_STEPS } from "../../tools/hosted/hosted.mjs";

// What is pending over a state, and why it stops, in a small repository of its own (docs/deploy.md §5.15).
const root = mkdtempSync(join(tmpdir(), "mechaboard-pending-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const LOCKS: string[] = JSON.parse(
  readFileSync("tools/deploy/locks.json", "utf8"),
);

let dir = "";
let n = 0;
const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=ci", "-c", "user.email=ci@example.com", ...args],
    { cwd: dir, encoding: "utf8" },
  ).trim();
const put = (file: string, text: string) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};
const commit = () => {
  git("add", ".");
  git("commit", "-qm", "x", "--allow-empty");
  return git("rev-parse", "HEAD");
};
const bootstrap = (version: string, body: string) =>
  put(
    "prisma/sql/bootstrap.sql",
    `BEGIN;\nSELECT set_config('app.bootstrap_version', '${version}', true);\n${body}\nCOMMIT;\n`,
  );
const V1 = "20260101000000";
const V2 = "20260102000000";
const REPAIR = "UPDATE t SET a = 1;";
const DONE = { migrations: ["20260101000000_a"], catalog: "one" };
const evaluate = (call: string) => {
  const r = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { databaseState, pendingOver } from "./tools/deploy/pending.mjs"; console.log(JSON.stringify(await (${call})));`,
    ],
    { cwd: dir, encoding: "utf8" },
  );
  expect(r.stderr).toBe("");
  return JSON.parse(r.stdout);
};
/** The reasons over a database that ran this bootstrap version and holds all but what changed. */
const reasons = (since: string | null, ran: string | null = V1) =>
  evaluate(`(async () => {
    const answers = { "public._prisma_migrations": ${JSON.stringify(DONE.migrations)}, "app.bootstrap_runs": [${JSON.stringify(ran)}], "public.vehicle_catalog_state": ["${DONE.catalog}"] };
    const db = { query: async (sql, args) => args ? { rows: [{ there: true }] } : { rows: (Object.entries(answers).find(([t]) => sql.includes(t))?.[1] ?? []).map((v) => ({ v })) } };
    return pendingOver(await databaseState(db), ${JSON.stringify(since)});
  })()`).reasons as string[];

beforeEach(() => {
  dir = join(root, `r${++n}`);
  for (const path of ["tools/deploy", "tools/db/migration-rules.mjs"])
    cpSync(path, join(dir, path), { recursive: true });
  put("prisma/migrations/20260101000000_a/migration.sql", "SELECT 1;");
  put("prisma/catalog/catalog.json", '{"version":"one"}');
  put("prisma/sql/lockdown.sql", "REVOKE ALL ON t FROM r;");
  put("package.json", '{"packageManager":"pnpm@1.0.0"}');
  bootstrap(V1, REPAIR);
  git("init", "-q");
});

describe("what stops a deploy", () => {
  it("is nothing when this very commit is deployed", () => {
    expect(reasons(commit())).toEqual([]);
  });

  it("is not knowing the last deploy, or not finding it", () => {
    commit();
    expect(reasons(null)).toEqual([
      expect.stringMatching(/^No se sabe cuál fue el último deploy/),
    ]);
    expect(reasons("c".repeat(40))).toEqual([
      expect.stringMatching(/^No se pudo comparar este deploy/),
    ]);
  });

  it("is each thing of its own file", () => {
    const last = commit();
    put("prisma/migrations/20260102000000_b/migration.sql", "DELETE FROM t;");
    put("prisma/sql/lockdown.sql", "DROP TABLE t;");
    put("prisma/catalog/catalog.json", '{"version":"two"}');
    bootstrap(V2, `${REPAIR}\nDELETE FROM u;`);
    commit();
    expect(reasons(last)).toEqual([
      "prisma/migrations/20260102000000_b/migration.sql, línea 1: DELETE en t",
      "prisma/sql/lockdown.sql, línea 1: DROP en t",
      "prisma/sql/bootstrap.sql, línea 4: DELETE en u",
      expect.stringMatching(/^prisma\/catalog\/catalog\.json: versión two/),
    ]);
  });

  it("is a change to any of the locks, the list's own included", () => {
    const last = commit();
    const more = (file: string) =>
      put(
        file,
        `${existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : ""}\n`,
      );
    for (const lock of LOCKS)
      more(/\.\w+$/.test(lock) ? lock : `${lock}/stop.mjs`);
    commit();
    const named = reasons(last).map((r) => r.split(": cambió")[0]);
    expect(named).toHaveLength(LOCKS.length);
    for (const lock of LOCKS)
      expect(
        named.some((f) => f.startsWith(lock)),
        lock,
      ).toBe(true);
  });

  it("is another version of pnpm, and no other change of package.json", () => {
    const last = commit();
    put("package.json", '{"packageManager":"pnpm@1.0.0","name":"x"}');
    expect(reasons(last)).toEqual([]);
    put("package.json", '{"packageManager":"pnpm@1.0.1"}');
    expect(reasons(last)).toEqual([
      "package.json (packageManager): cambió, y es parte del deploy o de su freno",
    ]);
  });

  it("is a lock taken off the list, whatever the new list says", () => {
    put("prisma.config.ts", "// one\n");
    const last = commit();
    put("tools/deploy/locks.json", '[":(exclude)prisma.config.ts"]');
    put("prisma.config.ts", "// two\n");
    commit();
    expect(reasons(last)).toEqual([
      "prisma.config.ts: cambió, y es parte del deploy o de su freno",
      "tools/deploy/locks.json: cambió, y es parte del deploy o de su freno",
    ]);
  });
});

describe("the bootstrap that database ran last", () => {
  it("is read from main's history, by its version", () => {
    commit();
    bootstrap(V2, `-- moved\n${REPAIR}`);
    expect(reasons(commit())).toEqual([]);
  });

  it.each([
    ["nothing it ran is known", null],
    ["main never held that version", "20991231000000"],
  ])("is unknown when %s", (_, ran) => {
    expect(reasons(commit(), ran)).toEqual([
      "prisma/sql/bootstrap.sql, línea 3: UPDATE en t",
    ]);
  });

  // A branch whose bootstrap changed after its version, merged: what the last deploy says of it decides.
  const merged = (...bodies: string[]) => {
    const before = commit();
    const main = git("branch", "--show-current");
    git("switch", "-qc", "b");
    for (const body of bodies) {
      bootstrap(V2, body);
      commit();
    }
    git("switch", "-q", main);
    git("merge", "-q", "--no-ff", "-m", "m", "b");
    return { before, after: git("rev-parse", "HEAD") };
  };

  it("is every text it had, when a deploy by hand may have run it", () => {
    const { before } = merged(
      "GRANT SELECT ON t TO r;",
      "GRANT SELECT ON t TO r;\nDELETE FROM u;",
    );
    expect(reasons(before, V2)).toEqual([
      "prisma/sql/bootstrap.sql, línea 4: DELETE en u",
    ]);
  });

  it("is every one of them, also a text the branch took back", () => {
    bootstrap(V2, REPAIR);
    const { before } = merged("GRANT SELECT ON t TO r;", REPAIR);
    expect(reasons(before, V2)).toEqual([]);
    expect(reasons(null, V2)).toContain(
      "prisma/sql/bootstrap.sql, línea 3: UPDATE en t",
    );
  });

  it("is the last deploy's own text, when it had that version: approved once, it passes", () => {
    const { before, after } = merged("SELECT 1 WHERE false;", "DELETE FROM u;");
    expect(reasons(before)).toEqual([
      "prisma/sql/bootstrap.sql, línea 3: DELETE en u",
    ]);
    expect(reasons(after, V2)).toEqual([]);
  });

  it("stops the job when a commit of its history can't be read", () => {
    const { before } = merged("DELETE FROM u;", "SELECT 1 WHERE false;");
    const blob = git("rev-parse", "HEAD^2^:prisma/sql/bootstrap.sql");
    rmSync(join(dir, ".git/objects", blob.slice(0, 2), blob.slice(2)));
    expect(() => reasons(before, V2)).toThrow();
  });

  it("is read past a commit that had no such file", () => {
    commit();
    rmSync(join(dir, "prisma/sql/bootstrap.sql"));
    commit();
    bootstrap(V2, REPAIR);
    expect(reasons(commit())).toEqual([]);
  });
});

it("stops at a folder that only Prisma would take for a migration", () => {
  const last = commit();
  put("prisma/migrations/20260109_fix/migration.sql", "DELETE FROM t;");
  put("prisma/migrations/migration_lock.toml", "");
  commit();
  expect(reasons(last)).toEqual([
    expect.stringMatching(/^prisma\/migrations\/20260109_fix: no empieza con/),
  ]);
  // CI refuses it before the merge.
  put(
    "tools/ci/migration-names.mjs",
    readFileSync("tools/ci/migration-names.mjs", "utf8"),
  );
  put("prisma/sql/bootstrap-versions.txt", "");
  const ci = spawnSync(
    process.execPath,
    ["tools/ci/migration-names.mjs", commit()],
    { cwd: dir, encoding: "utf8" },
  );
  expect(ci.status).toBe(1);
  expect(ci.stderr).toBe(
    "20260109_fix: a migration's name starts with its 14 digits, as in 20270115093000_limits.\n",
  );
});

it("looks inside a transaction that only reads, and leaves it", () => {
  // A text from before the versions is no answer for a database that has none.
  put("prisma/sql/bootstrap.sql", "SELECT 1;");
  commit();
  expect(
    evaluate(`(async () => {
      const said = [];
      const db = { query: async (sql) => { said.push(sql.split(" ").slice(0, 3).join(" ")); return { rows: [{ there: false }] }; } };
      const state = await databaseState(db);
      return [said, state];
    })()`),
  ).toEqual([
    [
      "BEGIN READ ONLY",
      "SELECT to_regclass($1) IS",
      "SELECT to_regclass($1) IS",
      "SELECT to_regclass($1) IS",
      "ROLLBACK",
    ],
    { migrations: [], bootstrap: null, catalog: null },
  ]);
});

// Everything the deploy loads, followed from its commands: a new file there is a lock too, or says here why not.
it("every file the deploy runs is a lock", () => {
  const LEFT_OUT = [
    // Changes with most tables, and only reads: a slip in it lets a hole by, never a row.
    "tools/db/rls-rules.mjs",
  ];
  const seen = new Set<string>();
  const follow = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, to] of readFileSync(file, "utf8").matchAll(
      /(?:from|import\(|import)\s*"(\.{1,2}\/[^"]+)"/g,
    ))
      follow(
        relative(resolve("."), resolve(dirname(file), to)).replaceAll(
          "\\",
          "/",
        ),
      );
  };
  follow("tools/deploy/job.mjs");
  follow("prisma.config.ts");
  for (const [cmd, [script]] of DEPLOY_STEPS)
    if (cmd === "node") follow(script);
  expect(seen.size).toBeGreaterThan(20);
  const locked = (f: string) =>
    LOCKS.some((l) => f === l || f.startsWith(`${l}/`));
  expect([...seen].filter((f) => !locked(f))).toEqual(LEFT_OUT);
  // Not here yet: one would change how pnpm runs the deploy's own commands.
  const ABSENT = ["pnpm-workspace.yaml", ".npmrc", ".pnpmfile.cjs"];
  for (const l of LOCKS)
    if (!ABSENT.includes(l)) expect(existsSync(l), l).toBe(true);
  expect(LOCKS).toEqual(expect.arrayContaining(ABSENT));
  expect(LOCKS).toContain("pnpm-lock.yaml");
});
