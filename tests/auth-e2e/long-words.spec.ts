import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged } from "../support/damages";
import { fits } from "../support/fits";
import { linked, unlock } from "../support/link-code";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";
import { cut } from "../support/uncut";
import { juridica, plateOf } from "../support/unique";
import { pastGuard } from "../support/past-guard";

// Every text a person writes, as one long word with no spaces, wraps inside its box on every screen that shows it (F2-K2): nothing cut off, nothing past the screen.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const long = (start: string, length = 60) =>
  `${start}${"m".repeat(length)}`.slice(0, length);

/** Every width at the page as it is, all its problems at once. */
async function wraps(page: Page, what: string, problems: string[]) {
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    if (!(await fits(page)))
      problems.push(`${what} at ${width}: scrolls sideways`);
    for (const c of await cut(page)) problems.push(`${what} at ${width}: ${c}`);
  }
}

test("a long word with no spaces wraps on every screen of the shop, and on the customer's link (F2-K2)", async ({
  page,
}) => {
  const t = await arrange.team("larguisimo");
  const { id: pending, path, email } = await linked(arrange, t);
  const { rows } = await db.query(
    "SELECT vehicle_id, customer_id FROM receptions WHERE id = $1",
    [pending],
  );
  const { vehicle_id: vehicle, customer_id: customer } = rows[0];
  await db.query("UPDATE shops SET name = $2 WHERE id = $1", [
    t.shopId,
    long("Transmisiones"),
  ]);
  for (const p of [t.owner, t.admin, t.reception, t.mechanic])
    await db.query("UPDATE profiles SET name = $2 WHERE id = $1", [
      p.id,
      long("Persona", 80),
    ]);
  const words = async (customerId: string, vehicleId: string) => {
    await arrange.written(
      t.owner,
      "UPDATE customers SET name = $2, notes = $3 WHERE id = $1 RETURNING id",
      [customerId, long("Cliente", 120), long("Notas", 400)],
    );
    await arrange.written(
      t.owner,
      "UPDATE vehicles SET make_other = $2, model_other = $3, engine = $4 WHERE id = $1 RETURNING id",
      [vehicleId, long("Marca"), long("Modelo"), long("Motor", 40)],
    );
  };
  await words(customer, vehicle);
  const draftOf = async () => {
    const d = await arrange.draft(t);
    const own = await db.query(
      "SELECT customer_id FROM vehicles WHERE id = $1",
      [d.vehicle],
    );
    await words(own.rows[0].customer_id, d.vehicle);
    await arrange.written(
      t.reception,
      `UPDATE receptions SET reported = $2, brought_by_name = $3, damages = $4, belongings = $5, belongings_note = $6, photos_none_reason = $7, step = 7 WHERE id = $1 RETURNING id`,
      [
        d.id,
        long("Reporta", 400),
        long("Trae", 120),
        JSON.stringify([
          { zone: "hood", kinds: ["dent"], note: long("Golpe") },
        ]),
        JSON.stringify([{ item: "other", text: long("Silla") }]),
        long("Valija", 200),
        long("Llovía", 200),
      ],
    );
    return { ...d, customer: own.rows[0].customer_id as string };
  };
  const [draft, received, voided] = [
    await draftOf(),
    await draftOf(),
    await draftOf(),
  ];
  for (const r of [received, voided])
    await receiveAsOwner(db, "id = $1", [r.id]);
  await pastGuard(db, "receptions", ["receptions_guard"], async (c) => {
    await c.query("UPDATE receptions SET accepted_by = $2 WHERE id = $1", [
      received.id,
      long("Acepta", 120),
    ]);
    await c.query(
      "UPDATE receptions SET reported = $2, damages = $3 WHERE id = $1",
      [
        pending,
        long("Reporta", 400),
        JSON.stringify([
          { zone: "hood", kinds: ["dent"], note: long("Golpe") },
        ]),
      ],
    );
    // Only a member voids: written here as the screen leaves it.
    await c.query(
      "UPDATE receptions SET status = 'voided', void_reason = $2, voided_at = now(), voided_by = $3 WHERE id = $1",
      [voided.id, long("Motivo", 300), t.owner.id],
    );
  });
  const orderOf = async (id: string) =>
    (
      await db.query<{ id: string }>(
        "SELECT id FROM work_orders WHERE reception_id = $1",
        [id],
      )
    ).rows[0].id;
  // Sent back with its reason, then taken by another person, still unfinished.
  const taken = await draftOf();
  await receiveAsOwner(db, "id = $1", [taken.id]);
  for (const [n, to, who, why] of [
    [1, "diagnostico", null, null],
    [2, "recibido", null, long("Devuelta", 300)],
    [3, "entregado", long("Lleva", 120), long("Motivo", 300)],
  ] as const)
    await arrange.written(
      t.reception,
      `INSERT INTO work_order_events (shop_id, order_id, to_state, revision, delivered_to, reason)
       VALUES ($1, $2, $3::order_state, $4, $5, $6) RETURNING id`,
      [t.shopId, await orderOf(taken.id), to, n, who, why],
    );
  const company = await arrange.written(
    t.owner,
    "INSERT INTO customers (shop_id, kind, name, phone, contact_name, contact_phone, id_type, id_number) VALUES ($1, 'company', $2, '+50622334455', $3, '+50688776655', 'cedula_juridica', $4) RETURNING id",
    [t.shopId, long("Empresa", 120), long("Contacto", 120), juridica()],
  );
  // A car that changed hands: «Dueños anteriores».
  await arrange.written(
    t.owner,
    "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
    [voided.vehicle, company],
  );
  await arrange.written(
    t.owner,
    "INSERT INTO vehicles (shop_id, customer_id, plate, no_plate, type) VALUES ($1, $2, $3, true, 'pickup') RETURNING id",
    [t.shopId, company, plateOf("SINPLACAMUYLA").slice(0, 20)],
  );

  const problems: string[] = [];
  await signIn(page, t.owner.email);
  for (const at of [
    "/app",
    "/app/clientes",
    "/app/clientes?q=Cliente",
    `/app/clientes/${received.customer}`,
    `/app/clientes/${company}`,
    `/app/clientes/${company}/editar`,
    `/app/clientes/${company}/borrar`,
    `/app/clientes/${company}/vehiculos/nuevo`,
    `/app/vehiculos/${received.vehicle}`,
    `/app/vehiculos/${voided.vehicle}`,
    `/app/vehiculos/${received.vehicle}/editar`,
    `/app/vehiculos/${received.vehicle}/dueno`,
    `/app/vehiculos/${received.vehicle}/dueno?q=Cliente`,
    `/app/recepciones/${received.id}`,
    `/app/recepciones/${pending}`,
    `/app/recepciones/${voided.id}`,
    `/app/recepciones/${received.id}/fecha`,
    `/app/recepciones/${received.id}/corregir?paso=2`,
    `/app/recepciones/${received.id}/corregir?paso=3`,
    `/app/recepciones/${received.id}/corregir?paso=6`,
    `/app/recepciones/${received.id}/anular`,
    `/app/ordenes/${await orderOf(received.id)}`,
    `/app/ordenes/${await orderOf(received.id)}/entregar`,
    `/app/ordenes/${await orderOf(voided.id)}`,
    `/app/ordenes/${await orderOf(taken.id)}`,
    "/app/recibir",
    "/app/recibir?q=Cliente",
    ...[1, 2, 3, 4, 5, 6, 7, 8].map(
      (n) => `/app/recibir?recepcion=${draft.id}&paso=${n}`,
    ),
    "/app/ajustes",
    "/app/ajustes/equipo",
    "/app/ajustes/equipo/historial",
    "/app/ajustes/aviso",
    "/app/perfil",
  ]) {
    await page.goto(at);
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
      at,
    ).toBeVisible();
    await wraps(page, at.replace(/[0-9a-f-]{36}/g, "…"), problems);
  }
  await page.goto("/app");
  await page.locator("summary[aria-label^='Su cuenta']").click();
  await wraps(page, "the account menu", problems);

  await page.context().clearCookies();
  await unlock(page, path, email);
  await wraps(page, "the customer's link", problems);
  expect(problems).toEqual([]);
});
