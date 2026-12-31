import type pg from "pg";
import type { Mark } from "../../src/lib/damage";
import { pastGuard } from "./past-guard";

/** Marks as a reception saved before DANOS3 holds them: `kind`, one for each part, any of the four of then. */
export type OldMark = {
  zone: string;
  kind: "scratch" | "dent" | "broken" | "other";
  note?: string;
};

/** Leaves a reception with those marks on a drawing, or with several damages each as DANOS3 wrote them, past the guard that writes today's. */
export const markedBefore = (
  db: pg.Pool,
  id: string,
  damages: (OldMark | Mark)[],
  drawing = "car",
) =>
  pastGuard(db, "receptions", "USER", (c) =>
    c.query(
      "UPDATE receptions SET damages = $2, damage_drawing = $3 WHERE id = $1",
      [id, JSON.stringify(damages), drawing],
    ),
  );
