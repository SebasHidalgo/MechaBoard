import type pg from "pg";

/** Writes what a table's triggers refuse, as only the database's owner can: they rest inside this one transaction, which holds the table's other writers, so no test beside it finds the guard off. */
export async function pastGuard<T>(
  db: pg.Pool,
  table: string,
  triggers: string[] | "USER",
  write: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const turn = (how: "DISABLE" | "ENABLE") =>
    `ALTER TABLE ${table} ${[triggers]
      .flat()
      .map((t) => `${how} TRIGGER ${t}`)
      .join(", ")}`;
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query(turn("DISABLE"));
    const written = await write(c);
    await c.query(turn("ENABLE"));
    await c.query("COMMIT");
    return written;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
