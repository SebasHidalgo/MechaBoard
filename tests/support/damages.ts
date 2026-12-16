import { randomInt } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import type pg from "pg";
import { zoneLabel } from "../../src/lib/damage";
import { createAccount, named } from "./auth";
import { shopWithOwner } from "./shops";

// Step 5's and step 6's specs (F2-G, F2-G2): a shop's people, a vehicle of a type, its draft ready for the step, and the drawing's zones.

export type Person = { email: string; id: string; name: string };
export type Team = Awaited<ReturnType<ReturnType<typeof arranged>["team"]>>;

/** The helpers of a spec, over its own pool. */
export function arranged(db: pg.Pool) {
  async function person(tag: string, name: string): Promise<Person> {
    const email = `dan-${tag}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
    await createAccount(email);
    await named(email, name);
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM auth.users WHERE email = lower($1)",
      [email],
    );
    return { email, id: rows[0].id, name };
  }
  // A shop with one of each role, written directly: the screens are what is tested.
  async function team(label: string) {
    const owner = await person(`${label}-d`, `Dueña ${label}`);
    const admin = await person(`${label}-a`, `Admin ${label}`);
    const reception = await person(`${label}-r`, `Lucía ${label}`);
    const mechanic = await person(`${label}-m`, `Mecánico ${label}`);
    const { id: shopId } = await shopWithOwner(owner.id, {
      name: `Taller Ñ ${label}`,
      canton: "103",
      phone: "2222-3333",
    });
    for (const [p, role] of [
      [admin, "admin"],
      [reception, "reception"],
      [mechanic, "mechanic"],
    ] as const)
      await db.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
        [shopId, p.id, role],
      );
    return { shopId, owner, admin, reception, mechanic };
  }
  // As the database's owner, by someone of the shop (the trail's actor).
  async function written(by: Person, sql: string, params: unknown[]) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.profile_id', $1, true)", [
        by.id,
      ]);
      const { rows } = await client.query<{ id: string }>(sql, params);
      await client.query("COMMIT");
      return rows[0]?.id;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  /** A vehicle of a type with its owner, and its draft with step 4 saved: step 5 is next. */
  async function draft(t: Team, type = "automobile") {
    const customer = await written(
      t.owner,
      `INSERT INTO customers (shop_id, kind, name, phone, has_whatsapp)
       VALUES ($1, 'person', 'Dora Ñ Daños', $2, true) RETURNING id`,
      [t.shopId, `+5068${randomInt(1_000_000, 9_999_999)}`],
    );
    const vehicle = await written(
      t.owner,
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4) RETURNING id",
      [t.shopId, customer, `DÑ${randomInt(100_000, 999_999)}`, type],
    );
    const id = await written(
      t.reception,
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [t.shopId, vehicle],
    );
    for (const step of [2, 4])
      await written(
        t.reception,
        "UPDATE receptions SET step = $2 WHERE id = $1 RETURNING id",
        [id, step],
      );
    return { id: id!, vehicle: vehicle! };
  }
  /** The same with step 5 saved as «Sin daños visibles»: step 6 is next. */
  async function draftPast5(t: Team, type = "automobile") {
    const d = await draft(t, type);
    await written(
      t.reception,
      "UPDATE receptions SET damages = '[]', step = 5 WHERE id = $1 RETURNING id",
      [d.id],
    );
    return d;
  }
  const saved = (id: string) =>
    db
      .query(
        "SELECT step, damage_drawing, damages, belongings, belongings_note, updated_by FROM receptions WHERE id = $1",
        [id],
      )
      .then((r) => r.rows[0]);
  return { team, written, draft, draftPast5, saved };
}

export const stepUrl = (id: string, n = 5) =>
  `/app/recibir?recepcion=${id}&paso=${n}`;
export const STEP_8 = /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=8$/;
export const next = (page: Page) =>
  page.getByRole("button", { name: "Seguir", exact: true }).click();
/** Step 6's address: where step 5's «Seguir» lands. */
export const STEP_6 = /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=6$/;
/** «Seguir» on step 5, then on step 6 as it stands: receiving, step 8. */
export async function toReceiving(page: Page) {
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  await next(page);
  await expect(page).toHaveURL(STEP_8);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A zone's own button: its name, and its kind once marked («Capó: golpe»). */
export const zoneButton = (page: Page, zone: string) =>
  page.getByRole("button", {
    name: new RegExp(`^${escaped(zoneLabel(zone))}(: |$)`),
  });
/** The zone as the drawing shows it. */
export const drawn = (scope: Page | Locator, zone: string) =>
  scope.locator(`svg [data-zone="${zone}"]`).first();
/** The step once its drawing runs. */
export const running = (page: Page) =>
  page.getByText("Toque la parte del vehículo donde ve un daño.");

/** A tap on the drawing where the zone's mark goes: the zone's button stands at that very point. */
export async function tap(page: Page, zone: string) {
  const at = zoneButton(page, zone);
  await at.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await at.boundingBox();
  if (!box) throw new Error(`no button for ${zone}`);
  await page.mouse.click(box.x + 1, box.y + 1);
}
/** The marks listed under the drawing. */
export const marked = (page: Page) =>
  page.getByRole("region", { name: /^Marcados/ });
