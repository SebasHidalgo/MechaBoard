// What a deploy of this checkout would still do to a database, and why the brake stops it (docs/deploy.md §5.15).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { migrationsIn } from "../db/migration-rules.mjs";
import { bootstrapFindings, fileFindings } from "./brake.mjs";

const BOOTSTRAP = "prisma/sql/bootstrap.sql";
const VERSIONS = "prisma/sql/bootstrap-versions.txt";
const LOCKDOWN = "prisma/sql/lockdown.sql";
const CATALOG = "prisma/catalog/catalog.json";
const migrationFile = (/** @type {string} */ m) =>
  `prisma/migrations/${m}/migration.sql`;
// What runs with the key or decides if it may: a change to it waits for a person too.
const LOCKS = [
  ".github/workflows/deploy-db.yml",
  "tools/deploy",
  "tools/hosted",
  "tools/pnpm.mjs",
  "tools/db/catalog-loader.mjs",
  "tools/db/catalog.mjs",
  "tools/db/check-migrations.mjs",
  "tools/db/migrate.mjs",
  "tools/db/migration-rules.mjs",
  "tools/db/migrations.mjs",
  "src/lib/db-tls.mjs",
  "prisma.config.ts",
];

const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "ignore"],
  });
const catalogIn = (/** @type {string} */ json) => JSON.parse(json).version;

/** @typedef {{ migrations: string[], bootstrap: string | null, catalog: string | null }} State what a database has: its migrations, the last bootstrap's text, the catalog's version */

/** What the base has, read only. @param {Pick<import("pg").ClientBase, "query">} db @returns {Promise<State>} */
export async function databaseState(db) {
  await db.query("BEGIN READ ONLY");
  try {
    /** @param {string} table @param {string} sql */
    const one = async (table, sql) =>
      (await db.query("SELECT to_regclass($1) IS NOT NULL AS there", [table]))
        .rows[0].there
        ? (await db.query(sql)).rows.map((r) => r.v)
        : [];
    const migrations = await one(
      "public._prisma_migrations",
      "SELECT migration_name AS v FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
    );
    const [version] = await one(
      "app.bootstrap_runs",
      "SELECT max(version) AS v FROM app.bootstrap_runs",
    );
    const [catalog] = await one(
      "public.vehicle_catalog_state",
      "SELECT version AS v FROM public.vehicle_catalog_state",
    );
    return {
      migrations,
      bootstrap: bootstrapOf(version),
      catalog: catalog ?? null,
    };
  } finally {
    await db.query("ROLLBACK");
  }
}

/** The text of a bootstrap version, from this checkout's history; null when it isn't there. @param {string | null | undefined} version */
function bootstrapOf(version) {
  const sha = readFileSync(VERSIONS, "utf8")
    .split("\n")
    .map((l) => l.split(" "))
    .find(([v]) => v === version)?.[1];
  if (!sha) return null;
  const holds = (/** @type {string} */ text) =>
    createHash("sha256").update(text).digest("hex") === sha;
  const now = readFileSync(BOOTSTRAP, "utf8");
  if (holds(now)) return now;
  for (const c of git("log", "--format=%H", "--", BOOTSTRAP).split("\n")) {
    if (!c) continue;
    const then = git("show", `${c}:${BOOTSTRAP}`);
    if (holds(then)) return then;
  }
  return null;
}

/** What a commit's deploy leaves, for a pull request: main, before its own. @param {string} commit @returns {State} */
export function commitState(commit) {
  return {
    migrations: git("ls-tree", "--name-only", `${commit}:prisma/migrations`)
      .split("\n")
      .filter((m) => /^\d{14}_/.test(m)),
    bootstrap: git("show", `${commit}:${BOOTSTRAP}`),
    catalog: catalogIn(git("show", `${commit}:${CATALOG}`)),
  };
}

/** The locks' files that differ from a commit's; null when that commit can't be read. @param {string} commit */
function locksChanged(commit) {
  try {
    return git(
      "diff",
      "--name-only",
      "--no-renames",
      commit,
      "HEAD",
      "--",
      ...LOCKS,
    )
      .split("\n")
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** This checkout's pending migrations over that state, and each reason to stop, in Spanish for who approves. @param {State} state @param {string | null} since the commit deployed last, whose locks judged it; null when none was @returns {{ pending: string[], reasons: string[] }} */
export function pendingOver(state, since) {
  const pending = migrationsIn()
    .filter((m) => !state.migrations.includes(m))
    .sort();
  /** @type {string[]} */
  const reasons = [];
  /** @param {string} file @param {import("./brake.mjs").Finding[]} found */
  const add = (file, found) =>
    reasons.push(...found.map((f) => `${file}, línea ${f.line}: ${f.why}`));
  const made = new Set();
  for (const m of pending) {
    const file = migrationFile(m);
    add(file, fileFindings(readFileSync(file, "utf8"), made));
  }
  add(LOCKDOWN, fileFindings(readFileSync(LOCKDOWN, "utf8")));
  add(
    BOOTSTRAP,
    bootstrapFindings(readFileSync(BOOTSTRAP, "utf8"), state.bootstrap),
  );
  const catalog = catalogIn(readFileSync(CATALOG, "utf8"));
  if (catalog !== state.catalog)
    reasons.push(
      `${CATALOG}: versión ${catalog} nueva; cargarla puede pasar vehículos guardados a otro nombre y quitar nombres`,
    );
  if (since) {
    const changed = locksChanged(since);
    reasons.push(
      ...(changed?.map(
        (f) => `${f}: cambió, y es parte del deploy o de su freno`,
      ) ?? ["No se pudo comparar este deploy y su freno con los del último"]),
    );
  }
  return { pending, reasons };
}

/** The repository's words a failure may be told with (cause.mjs). */
export const repoWords = () => {
  const migrations = migrationsIn();
  return {
    migrations,
    sql: [BOOTSTRAP, LOCKDOWN, ...migrations.map(migrationFile)].map((f) =>
      readFileSync(f, "utf8"),
    ),
  };
};
