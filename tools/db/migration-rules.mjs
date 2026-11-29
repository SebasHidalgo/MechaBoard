// What db:check-migrations requires: each migration the database applied is still its file, unchanged
// (tests/db/check-migrations.test.ts).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One line per applied migration that is missing from `dir` or differs from its file there.
 * @param {Pick<import("pg").ClientBase, "query">} db
 * @param {string} [dir]
 */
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
  return problems;
}
