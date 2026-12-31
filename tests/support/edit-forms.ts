import { expect, type Locator, type Page } from "@playwright/test";
import { addDays, dayLong, dayShown } from "../../src/lib/calendar";
import { crDayIn, dateField } from "./pickers";
import { receiveAsOwner } from "./received";
import type { shopDb, Team } from "./team";
import { mobile, plateOf } from "./unique";

// Every edit form, open on one person's screen while another saves the same (docs/forms.md, "Someone else's save"; F2-K2).
export type EditForm = {
  name: string;
  // Whose screen it is open on.
  me: "admin" | "reception";
  // The live topic that tells it of the other's save (docs/realtime.md, "What's live").
  topic: (t: Team) => string;
  // The dialog's and the notice's title.
  title: (t: Team) => string;
  /** What it edits, saved; its address, the other person's save, and what is saved now. */
  arrange: (
    db: Db,
    t: Team,
  ) => Promise<{
    href: string;
    theirs: () => Promise<unknown>;
    now: () => Promise<Record<string, unknown>>;
  }>;
  // The field this person writes in, and what they write.
  field: (page: Page) => Locator;
  mine: string;
  // The same in the browser's own field, before the scripts.
  mineBefore?: string;
  // What the dialog compares: theirs, mine; and what only the other person changed.
  row: { label: string; theirs: string; mine: string };
  also?: { label: string; value: string };
  // The field with the other person's save in it.
  theirsShown: string;
  save: string;
  // What a notice must leave where it is; else everything on the page. Ajustes has sections under its form.
  still?: string;
  /** What is saved with «Guardar lo mío», and with theirs. */
  saved: { mine: Record<string, unknown>; theirs: Record<string, unknown> };
};
export type Db = ReturnType<typeof shopDb>;

const one = (db: Db, sql: string, params: unknown[]) =>
  db.db.query(sql, params).then((r) => r.rows[0] as Record<string, unknown>);
const box = (page: Page, name: string | RegExp) =>
  page.getByRole("textbox", { name, exact: true });

async function received(db: Db, t: Team) {
  const owner = await db.customer(t, "Marta Ñ Recibida");
  const car = await db.vehicle(t, owner, plateOf("GE"));
  const id = await db.written(
    t.reception,
    "INSERT INTO receptions (shop_id, vehicle_id, damages) VALUES ($1, $2, '[]') RETURNING id",
    [t.shopId, car],
  );
  await receiveAsOwner(db.db, "id = $1", [id]);
  return id;
}

const theirDay = crDayIn(5);
const myDay = addDays(theirDay, 3);

export const EDIT_FORMS: EditForm[] = [
  {
    name: "«Editar cliente»",
    me: "reception",
    topic: () => ":customers",
    title: (t) => `${t.owner.name} guardó este cliente mientras usted escribía`,
    async arrange(db, t) {
      const id = await db.customer(t, "Marta Ñ Antes");
      return {
        href: `/app/clientes/${id}/editar`,
        theirs: () =>
          db.written(
            t.owner,
            "UPDATE customers SET notes = 'Paga por SINPE', email = 'marta@example.com' WHERE id = $1 RETURNING id",
            [id],
          ),
        now: () =>
          one(db, "SELECT notes, email FROM customers WHERE id = $1", [id]),
      };
    },
    field: (page) => box(page, /^Notas/),
    mine: "Prefiere la tarde",
    row: {
      label: "Notas",
      theirs: "Paga por SINPE",
      mine: "Prefiere la tarde",
    },
    also: { label: "Correo", value: "marta@example.com" },
    theirsShown: "Paga por SINPE",
    save: "Guardar cambios",
    saved: {
      mine: { notes: "Prefiere la tarde", email: "marta@example.com" },
      theirs: { notes: "Paga por SINPE", email: "marta@example.com" },
    },
  },
  {
    name: "«Editar vehículo»",
    me: "reception",
    topic: () => ":customers",
    title: (t) =>
      `${t.owner.name} guardó este vehículo mientras usted escribía`,
    async arrange(db, t) {
      const id = await db.vehicle(
        t,
        await db.customer(t, "Marta Ñ Carro"),
        plateOf("GV"),
      );
      return {
        href: `/app/vehiculos/${id}/editar`,
        theirs: () =>
          db.written(
            t.owner,
            "UPDATE vehicles SET year = 2018, color = 'blue' WHERE id = $1 RETURNING id",
            [id],
          ),
        now: () =>
          one(db, "SELECT year, color FROM vehicles WHERE id = $1", [id]),
      };
    },
    // The browser's own is a number field, before the scripts.
    field: (page) => page.locator("main input[name=year]"),
    mine: "2021",
    row: { label: "Año", theirs: "2018", mine: "2021" },
    also: { label: "Color", value: "Azul" },
    theirsShown: "2018",
    save: "Guardar cambios",
    saved: {
      mine: { year: 2021, color: "blue" },
      theirs: { year: 2018, color: "blue" },
    },
  },
  {
    name: "«Mi perfil»",
    me: "admin",
    // Only the person saves it: another tab of theirs.
    topic: (t) => `person:${t.admin.id}`,
    title: () => "Otra pestaña suya guardó su perfil mientras usted escribía",
    async arrange(db, t) {
      // As the profile stores it: 8888-8888.
      const phone = mobile().replace(/^.{4}/, "$&-");
      await db.written(
        t.admin,
        "UPDATE profiles SET name = 'Admin Ñ Antes' WHERE id = $1 RETURNING id",
        [t.admin.id],
      );
      return {
        href: "/app/perfil",
        theirs: () =>
          db.written(
            t.admin,
            "UPDATE profiles SET name = 'Admin Ñ Otra', phone = $2 WHERE id = $1 RETURNING id",
            [t.admin.id, phone],
          ),
        now: () =>
          one(
            db,
            "SELECT name, phone = $2 AS theirs FROM profiles WHERE id = $1",
            [t.admin.id, phone],
          ),
      };
    },
    field: (page) => box(page, "Nombre y apellido"),
    mine: "Admin Ñ Mía",
    row: {
      label: "Nombre y apellido",
      theirs: "Admin Ñ Otra",
      mine: "Admin Ñ Mía",
    },
    theirsShown: "Admin Ñ Otra",
    save: "Guardar",
    saved: {
      mine: { name: "Admin Ñ Mía", theirs: true },
      theirs: { name: "Admin Ñ Otra", theirs: true },
    },
  },
  {
    name: "Ajustes",
    me: "admin",
    topic: () => ":team",
    title: (t) =>
      `${t.owner.name} guardó los datos del taller mientras usted escribía`,
    async arrange(db, t) {
      const save = (name: string, canton: string) =>
        db.written(
          t.owner,
          "UPDATE shops SET name = $2, canton = $3 WHERE id = $1 RETURNING id",
          [t.shopId, name, canton],
        );
      await save("Taller Ñ Antes", "103");
      return {
        href: "/app/ajustes",
        theirs: () => save("Taller Ñ Suyo", "201"),
        now: () =>
          one(db, "SELECT name, canton FROM shops WHERE id = $1", [t.shopId]),
      };
    },
    field: (page) => box(page, "Nombre del taller"),
    mine: "Taller Ñ Mío",
    row: {
      label: "Nombre del taller",
      theirs: "Taller Ñ Suyo",
      mine: "Taller Ñ Mío",
    },
    also: { label: "Ubicación", value: "Alajuela" },
    theirsShown: "Taller Ñ Suyo",
    save: "Guardar cambios",
    still: "main form",
    saved: {
      mine: { name: "Taller Ñ Mío", canton: "201" },
      theirs: { name: "Taller Ñ Suyo", canton: "201" },
    },
  },
  {
    name: "«Cambiar fecha estimada»",
    me: "reception",
    topic: () => ":customers",
    title: (t) =>
      `${t.owner.name} guardó la fecha estimada mientras usted escribía`,
    async arrange(db, t) {
      const id = await received(db, t);
      const set = (day: string) =>
        db.written(
          t.owner,
          "UPDATE receptions SET promised_at = ($2 || 'T10:00:00-06:00')::timestamptz WHERE id = $1 RETURNING id",
          [id, day],
          { "app.shop_id": t.shopId, "app.estimating": "on" },
        );
      await set(crDayIn(2));
      return {
        href: `/app/recepciones/${id}/fecha`,
        theirs: () => set(theirDay),
        now: () =>
          one(
            db,
            "SELECT to_char(promised_at AT TIME ZONE 'America/Costa_Rica', 'YYYY-MM-DD HH24:MI') AS at FROM receptions WHERE id = $1",
            [id],
          ),
      };
    },
    field: dateField,
    mine: dayShown(myDay),
    mineBefore: myDay,
    row: {
      label: "Fecha estimada",
      theirs: dayLong(theirDay),
      mine: dayLong(myDay),
    },
    theirsShown: dayShown(theirDay),
    save: "Guardar fecha estimada",
    saved: {
      mine: { at: `${myDay} 10:00` },
      theirs: { at: `${theirDay} 10:00` },
    },
  },
  {
    name: "una corrección",
    me: "admin",
    topic: () => ":customers",
    title: (t) => `${t.owner.name} guardó esta parte mientras usted escribía`,
    async arrange(db, t) {
      const id = await received(db, t);
      return {
        href: `/app/recepciones/${id}/corregir?paso=6`,
        theirs: () =>
          db.written(
            t.owner,
            `UPDATE receptions SET belongings = '[{"item":"spare_tire","qty":1}]', belongings_note = 'La de él' WHERE id = $1 RETURNING id`,
            [id],
            { "app.shop_id": t.shopId, "app.correcting": "on" },
          ),
        now: () =>
          one(
            db,
            "SELECT belongings, belongings_note AS note FROM receptions WHERE id = $1",
            [id],
          ),
      };
    },
    field: (page) => box(page, /^Nota/),
    mine: "La mía",
    row: {
      label: "Nota de las pertenencias",
      theirs: "La de él",
      mine: "La mía",
    },
    also: { label: "Pertenencias", value: "Llanta de repuesto" },
    theirsShown: "La de él",
    save: "Guardar corrección",
    saved: {
      mine: { note: "La mía", belongings: [{ item: "spare_tire", qty: 1 }] },
      theirs: {
        note: "La de él",
        belongings: [{ item: "spare_tire", qty: 1 }],
      },
    },
  },
];

/** A draft is written a moment after the last change (docs/forms.md, "What's kept when you leave"). */
export const drafted = (page: Page, text: string) =>
  expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(sessionStorage)
          .filter(([k]) => k.startsWith("mechaboard:borrador:"))
          .map(([, v]) => v)
          .join(),
      ),
    )
    .toContain(text);

/** The form with its scripts running, its own fields in the browser's place: React rewrites a textarea's value as it takes over, and hides the browser's date and time fields a pass later. */
export const running = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator("main form:not([role=search])")
        .first()
        .evaluate(
          (f) =>
            Object.keys(f).some((k) => k.startsWith("__reactProps")) &&
            !f.querySelector("input[type=date], input[type=time]"),
        ),
    )
    .toBe(true);
