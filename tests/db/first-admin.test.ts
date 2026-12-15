import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { owner } from "./support/contexts";
import { rollback } from "./support/rollback";

// The SQL docs/deploy.md §2.17 gives for the first administrator, run as the SQL editor runs it.
const FIRST_ADMIN = /```sql\n\s*(-- Crea el perfil[\s\S]*?)\n\s*```/.exec(
  readFileSync("docs/deploy.md", "utf8"),
)?.[1];

describe("the first administrator's SQL", () => {
  it("makes a profile and a platform admin of an Auth user, and nothing else", async () => {
    expect(FIRST_ADMIN).toBeDefined();
    const email = `primera-${randomUUID()}@prueba.cr`;
    const sql = FIRST_ADMIN!
      .replaceAll("<correo>", email)
      .replaceAll("<su nombre>", "Primera Ñ");
    const id = randomUUID();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now())",
        [id, email],
      );
      await c.query(sql);
      const { rows } = await c.query(
        "SELECT p.name, p.email, a.note FROM profiles p JOIN platform_admins a ON a.profile_id = p.id WHERE p.id = $1",
        [id],
      );
      expect(rows).toEqual([{ name: "Primera Ñ", email, note: "Primera Ñ" }]);
      const memberships = await c.query(
        "SELECT 1 FROM memberships WHERE profile_id = $1",
        [id],
      );
      expect(memberships.rowCount).toBe(0);
    } finally {
      await rollback(c);
    }
  });
});
