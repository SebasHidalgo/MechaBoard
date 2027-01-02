// What a deploy of this checkout would still do to a database, and why the brake stops it (docs/deploy.md §5.15).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { migrationsIn, oddMigrationsIn } from "../db/migration-rules.mjs";
import { bootstrapFindings, fileFindings } from "./brake.mjs";

const BOOTSTRAP = "prisma/sql/bootstrap.sql";
const LOCKDOWN = "prisma/sql/lockdown.sql";
const CATALOG = "prisma/catalog/catalog.json";
const migrationFile = (/** @type {string} */ m) =>
  `prisma/migrations/${m}/migration.sql`;
// What runs with the key or decides if it may: a change to it waits for a person too (docs/deploy.md §5.15 says what is left out).
const LOCKS = "tools/deploy/locks.json";

const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "ignore"],
  });
const catalogIn = (/** @type {string} */ json) => JSON.parse(json).version;

/** @typedef {{ migrations: string[], bootstrap: string | null, catalog: string | null }} State what a database has: its migrations, its last bootstrap's version, the catalog's */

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
      bootstrap: version ?? null,
      catalog: catalog ?? null,
    };
  } finally {
    await db.query("ROLLBACK");
  }
}

const versionOf = (/** @type {string} */ sql) =>
  sql.match(/'app\.bootstrap_version', '(\d{14})'/)?.[1];

/** The bootstrap of a commit, null when it had none; a commit that can't be read throws. @param {string} commit */
const bootstrapAt = (commit) =>
  git("ls-tree", "--name-only", commit, "--", BOOTSTRAP).trim()
    ? git("show", `${commit}:${BOOTSTRAP}`)
    : null;

/** The texts a bootstrap version may have run there with: the one of the last deploy, or, when that one had another version, every text it had in main or in a branch merged to it, since a deploy by hand may have run any. @param {string | null} version @param {string | null} since */
function bootstrapsOf(version, since) {
  if (!version) return [];
  try {
    const last = since && bootstrapAt(since);
    if (last && versionOf(last) === version) return [last];
  } catch {
    // Said by locksChanged, which can't read it either.
  }
  const commits = git("rev-list", "--full-history", "HEAD", "--", BOOTSTRAP)
    .split("\n")
    .filter(Boolean);
  const texts = new Set([
    readFileSync(BOOTSTRAP, "utf8"),
    ...commits.map(bootstrapAt),
  ]);
  return [...texts].filter((sql) => sql && versionOf(sql) === version);
}

/** What a commit's deploy leaves, for a pull request: main, before its own. @param {string} commit @returns {State} */
export function commitState(commit) {
  return {
    migrations: git("ls-tree", "--name-only", `${commit}:prisma/migrations`)
      .split("\n")
      .filter((m) => /^\d{14}_/.test(m)),
    bootstrap: versionOf(git("show", `${commit}:${BOOTSTRAP}`)) ?? null,
    catalog: catalogIn(git("show", `${commit}:${CATALOG}`)),
  };
}

const pnpmIn = (/** @type {string} */ json) => JSON.parse(json).packageManager;

/** The locks' files that differ from a commit's, by its list and by this one: a list cut short hides nothing; and pnpm's own version. Null when that commit can't be read. @param {string} commit */
function locksChanged(commit) {
  try {
    const held = git("ls-tree", "--name-only", commit, "--", LOCKS).trim();
    const files = [
      ...JSON.parse(readFileSync(LOCKS, "utf8")),
      ...(held ? JSON.parse(git("show", `${commit}:${LOCKS}`)) : []),
    ];
    const changed = git(
      "--literal-pathspecs",
      "diff",
      "--name-only",
      "--no-renames",
      commit,
      "--",
      ...files,
    );
    const pnpm =
      pnpmIn(readFileSync("package.json", "utf8")) !==
      pnpmIn(git("show", `${commit}:package.json`));
    return [
      ...changed.split("\n").filter(Boolean),
      ...(pnpm ? ["package.json (packageManager)"] : []),
    ];
  } catch {
    return null;
  }
}

/** This checkout's pending migrations over that state, and each reason to stop, in Spanish for who approves. @param {State} state @param {string | null} since the commit deployed last; null when nobody knows, as the first time @returns {{ pending: string[], reasons: string[] }} */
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
  reasons.push(
    ...oddMigrationsIn().map(
      (m) =>
        `prisma/migrations/${m}: no empieza con sus 14 dígitos, y Prisma podría correrla sin que el freno la lea`,
    ),
  );
  // Known only if it is in every text that database may have run; with none, nothing is.
  const now = readFileSync(BOOTSTRAP, "utf8");
  const texts = bootstrapsOf(state.bootstrap, since);
  const found = new Map(
    (texts.length ? texts : [null])
      .flatMap((ran) => bootstrapFindings(now, ran))
      .map((f) => [`${f.line} ${f.why}`, f]),
  );
  add(
    BOOTSTRAP,
    [...found.values()].sort((a, b) => a.line - b.line),
  );
  const catalog = catalogIn(readFileSync(CATALOG, "utf8"));
  if (catalog !== state.catalog)
    reasons.push(
      `${CATALOG}: versión ${catalog} nueva; cargarla puede pasar vehículos guardados a otro nombre y quitar nombres`,
    );
  const changed = since ? locksChanged(since) : null;
  reasons.push(
    ...(changed?.map(
      (f) => `${f}: cambió, y es parte del deploy o de su freno`,
    ) ?? [
      since
        ? "No se pudo comparar este deploy y su freno con los del último"
        : "No se sabe cuál fue el último deploy de GitHub: es normal solo la primera vez",
    ]),
  );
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
