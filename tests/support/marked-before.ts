import type pg from "pg";

/** Marks as a reception saved before DANOS3 holds them: `kind`, one for each part, any of the four of then. */
export type OldMark = {
  zone: string;
  kind: "scratch" | "dent" | "broken" | "other";
  note?: string;
};

/** Leaves a reception with those marks on a drawing, past the guard that writes today's. */
export async function markedBefore(
  db: pg.Pool,
  id: string,
  damages: OldMark[],
  drawing = "car",
) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER USER");
    await c.query(
      "UPDATE receptions SET damages = $2, damage_drawing = $3 WHERE id = $1",
      [id, JSON.stringify(damages), drawing],
    );
    await c.query("ALTER TABLE receptions ENABLE TRIGGER USER");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
