import { expect, type Locator, type Page } from "@playwright/test";
import type pg from "pg";
import { zoneLabel } from "../../src/lib/damage";
import { createAccount, named } from "./auth";
import { literal } from "./regex";
import { shopWithOwner } from "./shops";
import { toast } from "./toasts";
import { mobile, plateOf, stamp } from "./unique";

// Step 5's and step 6's specs (F2-G, F2-G2): a shop's people, a vehicle of a type, its draft ready for the step, and the drawing's zones.

export type Person = { email: string; id: string; name: string };
export type Team = Awaited<ReturnType<ReturnType<typeof arranged>["team"]>>;

/** The helpers of a spec, over its own pool. */
export function arranged(db: pg.Pool) {
  async function person(tag: string, name: string): Promise<Person> {
    const email = `dan-${tag}+${stamp()}@mechaboard.test`;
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
  // As the database's owner, by someone of the shop (the trail's actor), with the settings the server gives it.
  async function written(
    by: Person,
    sql: string,
    params: unknown[],
    settings: Record<string, string> = {},
  ) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      for (const setting of Object.entries({
        "app.profile_id": by.id,
        ...settings,
      }))
        await client.query("SELECT set_config($1, $2, true)", setting);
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
  /** A vehicle of a type with its owner, and its draft with steps 2 to 4 answered (R8, F2-H3), or only step 2: the step after is next. */
  async function draft(t: Team, type = "automobile", through: 2 | 4 = 4) {
    const customer = await written(
      t.owner,
      `INSERT INTO customers (shop_id, kind, name, phone)
       VALUES ($1, 'person', 'Dora Ñ Daños', $2) RETURNING id`,
      [t.shopId, `+506${mobile()}`],
    );
    const vehicle = await written(
      t.owner,
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4) RETURNING id",
      [t.shopId, customer, plateOf("DÑ"), type],
    );
    const id = await written(
      t.reception,
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [t.shopId, vehicle],
    );
    const answers: [number, string][] = [
      [2, ""],
      [3, "reported = 'Ruido al frenar.', "],
      [4, "odometer_unreadable = true, fuel = 2, "],
    ];
    for (const [step, answer] of answers.filter(([n]) => n <= through))
      await written(
        t.reception,
        `UPDATE receptions SET ${answer}step = $2 WHERE id = $1 RETURNING id`,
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
export const STEP_7 = /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=7$/;
export const STEP_8 = /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=8$/;
export const next = (page: Page) =>
  page.getByRole("button", { name: "Seguir", exact: true }).click();
/** Step 6's address: where step 5's «Seguir» lands. */
export const STEP_6 = /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=6$/;
/** «Seguir» on step 5, then on step 6 with «No deja nada» (required now, F2-H3), marked unless it is, then step 7 without photos: receiving, step 8. */
export async function toReceiving(page: Page) {
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  await expect(
    page.getByRole("heading", { level: 2, name: "Pertenencias" }),
  ).toBeVisible();
  const none = page.getByRole("checkbox", { name: "No deja nada" });
  if (!(await none.isChecked())) await chipOf(page, "No deja nada").click();
  await expect(none).toBeChecked();
  await next(page);
  await expect(page).toHaveURL(STEP_7);
  await withoutPhotos(page);
}
/** Step 7 answered with «No se pudieron tomar fotos» and why (F2-I): receiving, step 8, is next. */
export async function withoutPhotos(
  page: Page,
  why = "Sin cámara en esta prueba.",
) {
  await expect(
    page.getByRole("heading", { level: 2, name: "Fotos" }),
  ).toBeVisible();
  const none = page.getByRole("checkbox", {
    name: "No se pudieron tomar fotos",
  });
  if (!(await none.isChecked()))
    await chipOf(page, "No se pudieron tomar fotos").click();
  await expect(none).toBeChecked();
  await page
    .getByRole("textbox", { name: "Por qué no se pudieron tomar" })
    .fill(why);
  await next(page);
  await expect(page).toHaveURL(STEP_8);
}

/** A checkbox drawn as a chip («No deja nada», «Sin daños visibles»): a tap anywhere on its words. */
export const chipOf = (page: Page, name: string) =>
  page.locator("label").filter({ hasText: new RegExp(`^${literal(name)}$`) });
/** Steps 3 and 4 as a person answers them, each required now (R8, F2-H3): the customer's words, then a mileage that cannot be read and half a tank; step 5 is next. */
export async function throughReading(page: Page, words = "Ruido al frenar.") {
  await page
    .getByRole("textbox", { name: "Lo que dice el cliente" })
    .fill(words);
  await next(page);
  await expect(page).toHaveURL(/&paso=4$/);
  await chipOf(page, "No se puede leer el kilometraje").click();
  await page.getByText("½", { exact: true }).click();
  await next(page);
  await expect(page).toHaveURL(/&paso=5$/);
}
/** A step refused by its own rule (docs/forms.md, "A step's own rule"): an error toast says it and no field does; the step's content and its «none» are marked. */
export async function stepRefused(page: Page, text: string, none?: string) {
  await expect(toast(page, "alert", text, "error")).toBeVisible();
  await expect(page.getByText(text, { exact: true })).toHaveCount(1);
  const marks = page.locator("[data-step-missing]");
  await expect(marks).toHaveCount(none ? 2 : 1);
  if (none)
    await expect(
      marks.filter({
        has: page.getByRole("checkbox", { name: none, exact: true }),
      }),
    ).toHaveCount(1);
}
/** Acting on the step settles its own rule: the toast and the marks go. */
export async function stepSettled(page: Page, text: string) {
  await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  await expect(page.locator("[data-step-missing]")).toHaveCount(0);
}
/** A zone's own button: its name, and its damages once marked («Capó: golpe»). */
export const zoneButton = (page: Page, zone: string) =>
  page.getByRole("button", {
    name: new RegExp(`^${literal(zoneLabel(zone))}(: |$)`),
  });
/** The zone as the drawing shows it, in the first view that has it. */
export const drawn = (scope: Page | Locator, zone: string) =>
  scope.locator(`svg [data-zone="${zone}"]:visible`).first();
/** The step once its drawing runs. */
export const running = (page: Page) =>
  page.getByText("Toque la parte del vehículo donde ve un daño.");
export const otherSide = (page: Page) =>
  page.getByRole("button", { name: "Ver el otro lado", exact: true });

/** The drawing on the side where a zone can be tapped. */
export async function showing(page: Page, zone: string) {
  if (await drawn(page, zone).isVisible()) return;
  await otherSide(page).click();
  await expect(drawn(page, zone)).toBeVisible();
}
/** The drawing where it stays: the side that slid in is in its place, and the page scrolls no more (a raw click waits for neither). */
export const atRest = (page: Page) =>
  page.evaluate(async () => {
    const slides = [...document.querySelectorAll("[data-corner]")].flatMap(
      (view) => view.getAnimations(),
    );
    await Promise.allSettled(slides.map((slide) => slide.finished));
    const frame = () => new Promise(requestAnimationFrame);
    for (let was = NaN; was !== scrollY;) {
      was = scrollY;
      for (let i = 0; i < 3; i++) await frame();
    }
  });
/** A tap on the drawing where the zone's mark goes: the zone's button stands at that very point. */
export async function tap(page: Page, zone: string) {
  await showing(page, zone);
  await atRest(page);
  const at = page.locator(`[data-part="${zone}"]`);
  await at.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await at.boundingBox();
  if (!box) throw new Error(`no button for ${zone}`);
  const point = [box.x + 1, box.y + 1] as const;
  // A toast this scroll left over the zone moves off once the page settles (toast-dock.ts).
  await expect
    .poll(
      () =>
        page.evaluate(
          ([x, y]) =>
            !!document.elementFromPoint(x, y)?.closest("[data-toaster]"),
          point,
        ),
      // Well under a toast's five seconds: one that never moves is not waited out.
      { message: `a toast stays over ${zone}`, timeout: 2_000 },
    )
    .toBe(false);
  await page.mouse.click(...point);
}
/** The marks listed under the drawing. */
export const marked = (page: Page) =>
  page.getByRole("region", { name: /^Marcados/ });
