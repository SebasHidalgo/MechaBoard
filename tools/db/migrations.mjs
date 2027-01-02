import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migrationsIn } from "./migration-rules.mjs";

// Each migration in one transaction with its record (docs/deploy.md §2.4, step 3); Prisma 7 applies a file statement by statement.

// Prisma's own table and lock, so its commands and this one see the same migrations and never run at once.
const TABLE = `CREATE TABLE IF NOT EXISTS public._prisma_migrations (
  id varchar(36) PRIMARY KEY NOT NULL,
  checksum varchar(64) NOT NULL,
  finished_at timestamptz,
  migration_name varchar(255) NOT NULL,
  logs text,
  rolled_back_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  applied_steps_count integer NOT NULL DEFAULT 0
)`;
const PRISMA_LOCK = 72707369;
// What Postgres runs only outside a transaction block, or not in the one that made an enum's value.
const OUTSIDE = new Set(["25001", "55P04"]);

/** Postgres' words, then what names no row: its code, and where in the file (tools/deploy/cause.mjs reads it). */
const errorLine = (/** @type {any} */ e, sql = "") =>
  [
    e?.message,
    e?.detail,
    e?.hint,
    e?.code &&
      `[${[
        `SQLSTATE ${e.code}`,
        e.table && `table ${e.table}`,
        e.column && `column ${e.column}`,
        e.constraint && `constraint ${e.constraint}`,
        e.position &&
          `line ${sql.slice(0, Number(e.position)).split("\n").length}`,
      ]
        .filter(Boolean)
        .join(", ")}]`,
  ]
    .filter(Boolean)
    .join(" ");

/** The folder's pending migrations in order, each with its record in one transaction; Prisma's own deploy for the one that cannot run in one. @param {Pick<import("pg").Client, "query">} db @param {string} dir @param {{ prismaDeploy: () => void, log?: (line: string) => void }} options @returns {Promise<{ applied: string[], outside?: string }>} */
export async function applyPending(
  db,
  dir,
  { prismaDeploy, log = (line) => console.log(line) },
) {
  const names = migrationsIn(dir).sort();
  await db.query(`SELECT pg_advisory_lock(${PRISMA_LOCK})`);
  let locked = true;
  try {
    await db.query(TABLE);
    const rows = (
      await db.query(
        "SELECT migration_name AS name, finished_at IS NOT NULL AS done FROM public._prisma_migrations WHERE rolled_back_at IS NULL",
      )
    ).rows;
    const failed = rows.find((r) => !r.done);
    if (failed)
      throw new Error(
        `${failed.name} failed in an earlier deploy and is not marked rolled back. Fix what its message named, then mark it (pnpm exec prisma migrate resolve --rolled-back ${failed.name} locally; docs/deploy.md §5.1 for the hosted project) and deploy again. Nothing was applied.`,
      );
    const done = new Set(rows.map((r) => r.name));
    const pending = names.filter((m) => !done.has(m));
    const applied = [];
    for (const name of pending) {
      const file = readFileSync(join(dir, name, "migration.sql"));
      const checksum = createHash("sha256").update(file).digest("hex");
      await db.query("BEGIN");
      try {
        await db.query(file.toString("utf8"));
        await db.query(
          `INSERT INTO public._prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count)
           VALUES ($1, $2, $3, now(), 1)`,
          [randomUUID(), checksum, name],
        );
        await db.query("COMMIT");
      } catch (e) {
        await db.query("ROLLBACK");
        const code = /** @type {any} */ (e)?.code;
        if (!OUTSIDE.has(code))
          throw new Error(
            `${name} failed, and nothing of it was applied (one transaction): ${errorLine(e, file.toString("utf8"))}${
              applied.length ? ` Applied before it: ${applied.join(", ")}.` : ""
            } Nothing after it ran.`,
          );
        if (pending.length - applied.length > 1)
          throw new Error(
            `${name} can't run in one transaction (${errorLine(e)}). Deploy it alone, in its own pull request, with no other migration pending.${
              applied.length ? ` Applied before it: ${applied.join(", ")}.` : ""
            } Nothing else was applied.`,
          );
        log(
          `${name} can't run in one transaction: it is the only one pending, so Prisma applies it statement by statement.`,
        );
        // Prisma takes the same lock: held here, it would wait forever.
        locked = false;
        await db.query(`SELECT pg_advisory_unlock(${PRISMA_LOCK})`);
        prismaDeploy();
        return { applied, outside: name };
      }
      applied.push(name);
      log(`Applied ${name} in one transaction.`);
    }
    if (!applied.length) log("No migration pending.");
    return { applied };
  } finally {
    if (locked) await db.query(`SELECT pg_advisory_unlock(${PRISMA_LOCK})`);
  }
}
