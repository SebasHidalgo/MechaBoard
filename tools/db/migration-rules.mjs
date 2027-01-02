import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const newestOf = (/** @type {string[]} */ names) => names.toSorted().at(-1);
const early = (/** @type {string} */ name, /** @type {string} */ newest) =>
  `${name} sorts before ${newest}, which is applied already: it would run after migrations written without it. Give it a later name (CLAUDE.md, "Migrations").`;

const foldersIn = (/** @type {string} */ dir) =>
  readdirSync(dir).filter((m) => existsSync(join(dir, m, "migration.sql")));

/** A folder's migrations, by name. */
export const migrationsIn = (dir = "prisma/migrations") =>
  foldersIn(dir).filter((m) => /^\d{14}_/.test(m));

/** The folders only Prisma would take for a migration: no check here sees them. */
export const oddMigrationsIn = (dir = "prisma/migrations") =>
  foldersIn(dir).filter((m) => !/^\d{14}_/.test(m));

/** One line per name a change may not bring (CLAUDE.md, "Migrations"): a migration on main gone or renamed, a new one that sorts before main's newest, or a new name a day past both today and the newest. @typedef {{ migrations: string[], versions: string[] }} Names @param {{ was: Names, now: Names, today: string }} change today as 20261222 */
export function nameProblems({ was, now, today }) {
  const added = now.migrations.filter((m) => !was.migrations.includes(m));
  const newest = newestOf(was.migrations);
  const stamp =
    newestOf([...was.migrations, ...was.versions])?.slice(0, 14) ?? "";
  const last = stamp.slice(0, 8) > today ? stamp.slice(0, 8) : today;
  const day = `${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6)}`;
  return [
    ...was.migrations
      .filter((m) => !now.migrations.includes(m))
      .map(
        (m) =>
          `${m} is on main but not here: an applied migration is never renamed nor deleted.`,
      ),
    ...added
      .filter((m) => newest && m < newest)
      .map((m) => early(m, newest ?? "")),
    ...[...added, ...now.versions.filter((v) => !was.versions.includes(v))]
      .filter((n) => n.slice(0, 8) > last)
      .map(
        (n) =>
          `${n} is dated past ${day}: names run no further ahead of the calendar. Use today's date, or, while the newest name (${stamp}) is ahead of it, that day at a later time.`,
      ),
  ];
}

/** One line per applied migration missing from `dir` or differing from its file there, and per pending one that sorts before the newest applied. @param {Pick<import("pg").ClientBase, "query">} db @param {string} [dir] */
export async function migrationProblems(db, dir = "prisma/migrations") {
  const table = await db.query(
    "SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS present",
  );
  if (!table.rows[0].present) return [];
  // Prisma keeps each applied migration's SHA-256; a rolled-back one runs again, so it may change.
  const applied = await db.query(
    `SELECT migration_name AS name, checksum FROM public._prisma_migrations
     WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY started_at, migration_name`,
  );
  const problems = [];
  for (const m of applied.rows) {
    const file = join(dir, m.name, "migration.sql");
    if (!existsSync(file)) {
      problems.push(
        `${m.name} is applied to this database but is not in ${dir}: an older checkout. Deploy from main, or from a branch made from it after that migration.`,
      );
      continue;
    }
    const sum = createHash("sha256").update(readFileSync(file)).digest("hex");
    if (sum !== m.checksum)
      problems.push(
        `${m.name} differs from what this database applied: ${file} changed after it ran. A migration that ran is never edited: restore it (git log -p -- ${file}) and make the change a new migration.`,
      );
  }
  const names = applied.rows.map((m) => m.name);
  const newest = newestOf(names);
  if (newest)
    for (const m of migrationsIn(dir).sort())
      if (m < newest && !names.includes(m)) problems.push(early(m, newest));
  return problems;
}
