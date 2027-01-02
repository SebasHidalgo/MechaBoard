import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// GitHub's deploy job against a database of its own on the test server: each way it ends (docs/deploy.md §5.15).
const ADMIN =
  process.env.TEST_ADMIN_URL ??
  "postgresql://postgres:postgres@127.0.0.1:25339/postgres";
const NAME = "zz_deploy_job";
const at = new URL(process.env.DIRECT_URL!);
const TEMPLATE = at.pathname.slice(1);
at.pathname = `/${NAME}`;
const url = at.toString();

const root = mkdtempSync(join(tmpdir(), "mechaboard-deploy-job-"));
// Invented, as everything here: what must never reach a public log.
const PERSON = "Ana Inventada";
const ADDRESS = "ana.inventada@example.com";

const admin = async (...queries: string[]) => {
  const c = new pg.Client({ connectionString: ADMIN });
  await c.connect();
  try {
    for (const q of queries) await c.query(q);
  } finally {
    await c.end();
  }
};
const rows = async (sql: string) => {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql)).rows;
  } finally {
    await c.end();
  }
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=ci", "-c", "user.email=ci@example.com", ...args],
    { cwd, encoding: "utf8" },
  );

// A checkout of this one's deploy, to change: the repo's own files are never touched.
let n = 0;
function checkout(change: (dir: string) => void = () => {}) {
  const dir = join(root, `c${++n}`);
  for (const path of ["tools", "src/lib", "prisma"])
    cpSync(path, join(dir, path), { recursive: true });
  for (const path of ["package.json", "prisma.config.ts"])
    cpSync(path, join(dir, path));
  symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "junction");
  git(dir, "init", "-q");
  git(dir, "add", "prisma", "tools", "src", "package.json");
  git(dir, "commit", "-qm", "deployed");
  change(dir);
  // The job's own plan and deploy; only the target's check, which takes Supabase's addresses alone, is left out.
  writeFileSync(
    join(dir, "run.mjs"),
    `import { pendingOn, runSteps } from "./tools/deploy/apply.mjs";
import { Stop } from "./tools/deploy/stop.mjs";
const [url, what] = process.argv.slice(2);
try {
  const plan = await pendingOn(url, "${git(dir, "rev-parse", "HEAD").trim()}");
  if (what === "plan") console.log(JSON.stringify(plan));
  else runSteps({ url, ref: "abcdefghijklmnopqrst" });
} catch (e) {
  console.log(e instanceof Stop ? e.message : "NOT A STOP " + e.stack);
  process.exitCode = 1;
}
`,
  );
  return dir;
}
const migration = (dir: string, name: string, sql: string) => {
  mkdirSync(join(dir, "prisma", "migrations", name));
  writeFileSync(join(dir, "prisma", "migrations", name, "migration.sql"), sql);
};
function job(dir: string, what = "apply", to = url) {
  const r = spawnSync(process.execPath, ["run.mjs", to, what], {
    cwd: dir,
    encoding: "utf8",
  });
  return { status: r.status, log: `${r.stdout}${r.stderr}` };
}
const plan = (dir: string) => JSON.parse(job(dir, "plan").log);
const applied = async () =>
  (
    await rows(
      "SELECT migration_name AS name FROM _prisma_migrations WHERE migration_name LIKE '2099%' ORDER BY 1",
    )
  ).map((r) => r.name);
const lastBootstrap = async () =>
  (await rows("SELECT max(version) AS v FROM app.bootstrap_runs"))[0].v;
const private_ = [PERSON, ADDRESS, "example.com", at.password + "@", at.host];

beforeAll(async () => {
  await admin(
    `DROP DATABASE IF EXISTS ${NAME}_base WITH (FORCE)`,
    `CREATE DATABASE ${NAME}_base TEMPLATE ${TEMPLATE} OWNER ${at.username}`,
  );
}, 60_000);
beforeEach(async () => {
  await admin(
    `DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`,
    `CREATE DATABASE ${NAME} TEMPLATE ${NAME}_base OWNER ${at.username}`,
  );
  await rows(
    `CREATE TABLE public.zz_people (id int PRIMARY KEY, name text, email text);
     ALTER TABLE public.zz_people ENABLE ROW LEVEL SECURITY;
     INSERT INTO public.zz_people VALUES (1, '${PERSON}', '${ADDRESS}'), (2, '${PERSON}', '${ADDRESS}')`,
  );
}, 60_000);
afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await admin(
    `DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`,
    `DROP DATABASE IF EXISTS ${NAME}_base WITH (FORCE)`,
  );
});

describe("GitHub's deploy job", () => {
  it("with nothing pending, runs every step and changes nothing", async () => {
    const dir = checkout();
    expect(plan(dir)).toEqual({ pending: [], reasons: [] });
    const count = "SELECT count(*)::int AS n FROM _prisma_migrations";
    const before = await rows(count);
    const { status, log } = job(dir);
    expect(log.trim().split("\n")).toEqual([
      "node tools/db/check-migrations.mjs: done",
      "pnpm db:lockdown: done",
      "node tools/db/migrate.mjs: done",
      "node tools/db/catalog.mjs: done",
      "pnpm db:bootstrap: done",
      "node tools/db/check-rls.mjs: done",
    ]);
    expect(status).toBe(0);
    expect(await rows(count)).toEqual(before);
  });

  it("applies what is pending, and names it", async () => {
    const dir = checkout((d) =>
      migration(
        d,
        "20990101000000_add",
        "ALTER TABLE zz_people ADD COLUMN seen boolean NOT NULL DEFAULT false;",
      ),
    );
    expect(plan(dir)).toEqual({ pending: ["20990101000000_add"], reasons: [] });
    expect(job(dir).status).toBe(0);
    expect(await applied()).toEqual(["20990101000000_add"]);
    expect(await rows("SELECT DISTINCT seen FROM zz_people")).toEqual([
      { seen: false },
    ]);
  });

  it("says where a migration failed, never the row that failed it, and leaves nothing of it", async () => {
    const dir = checkout((d) => {
      migration(
        d,
        "20990101000000_first",
        "CREATE INDEX zz_i ON zz_people (id);",
      );
      migration(
        d,
        "20990102000000_rule",
        'ALTER TABLE zz_people ADD COLUMN seen int;\n\nCREATE UNIQUE INDEX "zz_people_email_key" ON zz_people (email);',
      );
      migration(
        d,
        "20990103000000_after",
        "CREATE INDEX zz_j ON zz_people (id);",
      );
    });
    // The step itself quotes the person, which is why its output stays in the job.
    const raw = spawnSync(process.execPath, ["tools/db/migrate.mjs"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, DIRECT_URL: url },
    });
    expect(raw.stderr).toContain(ADDRESS);
    const { status, log } = job(dir);
    expect(status).toBe(1);
    for (const p of private_) expect(log).not.toContain(p);
    expect(log).toContain("node tools/db/migrate.mjs: failed");
    expect(log).toContain("migration 20990102000000_rule");
    expect(log).toMatch(
      /SQLSTATE 23505, table zz_people, constraint zz_people_email_key/,
    );
    expect(await applied()).toEqual(["20990101000000_first"]);
    expect(
      await rows(
        "SELECT 1 FROM information_schema.columns WHERE table_name = 'zz_people' AND column_name = 'seen'",
      ),
    ).toEqual([]);
  });

  it("gives a check's own words without the values that fill them", async () => {
    const dir = checkout((d) =>
      migration(
        d,
        "20990101000000_check",
        `DO $$ DECLARE who text; BEGIN SELECT string_agg(name, ', ') INTO who FROM zz_people;
         RAISE EXCEPTION 'zz_people: these hold no phone, set it first: %. Then deploy again.', who; END $$;`,
      ),
    );
    const { log } = job(dir);
    for (const p of private_) expect(log).not.toContain(p);
    expect(log).toContain(
      "«zz_people: these hold no phone, set it first: …. Then deploy again.»",
    );
  });

  const bootstrapWith = (dir: string, sql: string) => {
    const file = join(dir, "prisma", "sql", "bootstrap.sql");
    const now = readFileSync(file, "utf8")
      .replace(
        /'app\.bootstrap_version', '\d{14}'/,
        "'app.bootstrap_version', '20990101000000'",
      )
      .replace(/^COMMIT;\s*$/m, `${sql}\nCOMMIT;\n`);
    writeFileSync(file, now);
  };

  it("undoes a bootstrap that fails, keeps the migrations before it, and quotes no row", async () => {
    const was = await lastBootstrap();
    const dir = checkout((d) => {
      migration(
        d,
        "20990101000000_add",
        "ALTER TABLE zz_people ADD COLUMN seen int;",
      );
      bootstrapWith(
        d,
        "GRANT SELECT ON zz_people TO app_user;\nALTER TABLE zz_people ADD CONSTRAINT zz_one UNIQUE (email);",
      );
    });
    const { status, log } = job(dir);
    expect(status).toBe(1);
    for (const p of private_) expect(log).not.toContain(p);
    expect(log).toContain("node tools/db/migrate.mjs: done");
    expect(log).toContain("pnpm db:bootstrap: failed");
    expect(log).toMatch(/Prisma P\d{4}/);
    expect(await applied()).toEqual(["20990101000000_add"]);
    expect(await lastBootstrap()).toBe(was);
    expect(
      await rows(
        "SELECT has_table_privilege('app_user', 'zz_people', 'SELECT') AS yes",
      ),
    ).toEqual([{ yes: false }]);
  });

  it("ends red when db:check-rls finds a hole, with no word of which", async () => {
    const dir = checkout((d) =>
      bootstrapWith(d, "GRANT TRUNCATE ON public.customers TO app_user;"),
    );
    const { status, log } = job(dir);
    expect(status).toBe(1);
    expect(log).toContain("node tools/db/check-rls.mjs: failed");
    expect(log).toMatch(/db:check-rls found \d+ problem\(s\), not said here/);
    expect(log).not.toMatch(/customers|TRUNCATE/);
    expect(await lastBootstrap()).toBe("20990101000000");
  });

  it("runs nothing when the database does not answer, and names no address", () => {
    const dir = checkout();
    const { status, log } = job(
      dir,
      "apply",
      "postgresql://postgres:secret@127.0.0.1:1/x",
    );
    expect(status).toBe(1);
    expect(log.trim()).toBe(
      "The database did not answer what is pending (ECONNREFUSED). Nothing was run.",
    );
  });

  it("stops at what would touch rows, reading the last bootstrap from the history", () => {
    const dir = checkout((d) => {
      migration(d, "20990101000000_purge", "\nDELETE FROM zz_people;");
      bootstrapWith(d, "UPDATE zz_people SET name = '';");
      const catalog = join(d, "prisma", "catalog", "catalog.json");
      writeFileSync(
        catalog,
        readFileSync(catalog, "utf8").replace(
          /"version": "\w+"/,
          '"version": "zz"',
        ),
      );
    });
    const { pending, reasons } = plan(dir);
    expect(pending).toEqual(["20990101000000_purge"]);
    expect(reasons).toEqual([
      "prisma/migrations/20990101000000_purge/migration.sql, línea 2: DELETE en zz_people",
      expect.stringMatching(
        /^prisma\/sql\/bootstrap\.sql, línea \d+: UPDATE en zz_people$/,
      ),
      expect.stringMatching(
        /^prisma\/catalog\/catalog\.json: versión zz nueva/,
      ),
    ]);
  });

  it("takes a migration that failed or was rolled back as pending", async () => {
    const dir = checkout();
    const [{ name }] = await rows(
      "SELECT max(migration_name) AS name FROM _prisma_migrations",
    );
    for (const undone of [
      "rolled_back_at = now()",
      "rolled_back_at = NULL, finished_at = NULL",
    ]) {
      await rows(
        `UPDATE _prisma_migrations SET ${undone} WHERE migration_name = '${name}'`,
      );
      expect(plan(dir).pending).toEqual([name]);
    }
  });

  it("stops when the history doesn't hold the bootstrap that database ran", async () => {
    await rows(
      "INSERT INTO app.bootstrap_runs (version) VALUES ('20981231000000')",
    );
    const { reasons } = plan(checkout());
    expect(reasons.length).toBeGreaterThan(5);
    expect(reasons.join()).toContain("UPDATE en customers");
  });

  it("an older checkout stops at the first step", async () => {
    const dir = checkout();
    const newer = checkout((d) =>
      migration(
        d,
        "20990101000000_add",
        "CREATE INDEX zz_i ON zz_people (id);",
      ),
    );
    expect(job(newer).status).toBe(0);
    const { status, log } = job(dir);
    expect(status).toBe(1);
    expect(log).toContain("node tools/db/check-migrations.mjs: failed");
    expect(log).toContain("but is not in prisma/migrations");
  });
});
