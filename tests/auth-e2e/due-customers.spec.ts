import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Team } from "../support/damages";
import { fits } from "../support/fits";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { mobile } from "../support/unique";

// A customer's data ends with time (docs/f2.md, R15, F2-K2): the Dueño's list in Inicio, «Conservar» and «Borrar ahora».
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const scripts = "**/_next/static/chunks/**/*.js";

/** Added that long ago, with no reception, and noticed days ago by the daily job. */
async function due(t: Team, name: string, noticed = 5) {
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [t.shopId, name, `+506${mobile()}`],
  );
  await dated(
    "customers",
    "UPDATE customers SET created_at = now() - interval '6 years' WHERE id = $1",
    [rows[0].id],
  );
  await db.query(
    "INSERT INTO customer_retention (shop_id, customer_id, noticed_at) VALUES ($1, $2, now() - $3 * interval '1 day')",
    [t.shopId, rows[0].id, noticed],
  );
  return rows[0].id;
}
/** The database's clock writes these dates: the table's triggers rest for this one row. */
async function dated(table: string, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
    await client.query(sql, params);
    await client.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const list = (page: Page) =>
  page.getByRole("region", { name: "Clientes que no vuelven hace 5 años" });
const row = (page: Page, name: string) =>
  list(page).getByRole("listitem").filter({ hasText: name });
const keep = (page: Page, name: string) =>
  page.getByRole("button", { name: `Conservar los datos de ${name}` });
const KEPT = "Se conservan los datos. En un año se le pregunta de nuevo.";
const ANSWERED = "Ese cliente ya no está en la lista: alguien ya respondió.";

test("the owner keeps one and erases another, each row with its day; no other role sees them", async ({
  page,
  browser,
}) => {
  const t = await arrange.team("vencidos");
  await due(t, "Ana Vieja", 5);
  const erased = await due(t, "Beto Viejo", 9);
  // One who did come, more than five years ago.
  const d = await arrange.draft(t);
  await db.query("UPDATE receptions SET damages = '[]' WHERE id = $1", [d.id]);
  await receiveAsOwner(db, "id = $1", [d.id]);
  await dated(
    "receptions",
    "UPDATE receptions SET received_at = '2020-03-12T18:00:00Z', accepted_at = '2020-03-12T18:00:00Z', created_at = '2020-03-12T17:00:00Z' WHERE id = $1",
    [d.id],
  );
  await dated(
    "customers",
    "UPDATE customers SET created_at = '2020-03-12T17:00:00Z' WHERE id = (SELECT customer_id FROM vehicles WHERE id = $1)",
    [d.vehicle],
  );
  await db.query(
    `INSERT INTO customer_retention (shop_id, customer_id, noticed_at)
     SELECT v.shop_id, v.customer_id, now() - interval '1 day' FROM vehicles v WHERE v.id = $1`,
    [d.vehicle],
  );
  const day = (days: number) =>
    new Intl.DateTimeFormat("es-CR", {
      timeZone: "America/Costa_Rica",
      dateStyle: "medium",
    }).format(new Date(Date.now() + days * 86_400_000));

  await signIn(page, t.owner.email);
  await page.goto("/app");
  // Those erased first at the top.
  await expect(list(page).getByRole("listitem")).toContainText([
    "Beto Viejo",
    "Ana Vieja",
    "Dora Ñ Daños",
  ]);
  await expect(row(page, "Beto Viejo")).toContainText("Sin recepciones");
  await expect(row(page, "Beto Viejo")).toContainText(
    `Se borra desde el ${day(21)}`,
  );
  await expect(row(page, "Dora Ñ Daños")).toContainText(
    "Última recepción: 12 mar 2020",
  );
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `at ${width}`).toBe(true);
  }

  // Another tab of theirs, open since before.
  const other = await page.context().newPage();
  await other.goto("/app");
  await expect(keep(other, "Ana Vieja")).toBeVisible();

  await keep(page, "Ana Vieja").focus();
  await page.keyboard.press("Enter");
  await expect(toast(page, "status", KEPT)).toBeVisible();
  await expect(row(page, "Ana Vieja")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Clientes que no vuelven hace 5 años" }),
  ).toBeFocused();
  // Live, without reloading.
  await expect(row(other, "Ana Vieja")).toHaveCount(0);

  await row(page, "Beto Viejo")
    .getByRole("link", { name: "Borrar ahora los datos de Beto Viejo" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/clientes/${erased}/borrar$`));
  await page
    .getByRole("textbox", {
      name: "Para confirmar, escriba el nombre del cliente",
    })
    .fill("Beto Viejo");
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, borrar" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cliente borrado" }),
  ).toBeVisible();
  await page.goto("/app");
  await expect(list(page).getByRole("listitem")).toHaveCount(1);

  // Historial names whom it kept, never the erased one.
  await page.goto("/app/ajustes/equipo/historial");
  const lines = page.getByRole("listitem");
  await expect(
    lines.filter({ hasText: "decidió conservar un año más los datos de" }),
  ).toContainText("Ana Vieja");
  await expect(lines.filter({ hasText: "Beto Viejo" })).toHaveCount(0);

  const others = await browser.newContext();
  for (const who of [t.admin, t.reception, t.mechanic]) {
    const p = await others.newPage();
    await signIn(p, who.email);
    await p.goto("/app");
    await expect(p.getByRole("heading", { name: "La pizarra" })).toBeVisible();
    await expect(list(p)).toHaveCount(0);
    await others.clearCookies();
    await p.close();
  }
  await others.close();
});

test("«Conservar» before the scripts, and on a page whose customer was answered meanwhile", async ({
  page,
}) => {
  const t = await arrange.team("vencidossin");
  await due(t, "Ana Vieja");
  const gone = await due(t, "Beto Viejo");
  await signIn(page, t.owner.email);
  await page.route(scripts, (r) => r.abort());
  await page.goto("/app");
  // Kept from another page while this one stays as it was.
  await db.query(
    "UPDATE customer_retention SET noticed_at = NULL, kept_until = now() + interval '1 year' WHERE customer_id = $1",
    [gone],
  );
  await keep(page, "Beto Viejo").click();
  await expect(toast(page, "status", ANSWERED)).toBeVisible();
  await expect(row(page, "Beto Viejo")).toHaveCount(0);
  await keep(page, "Ana Vieja").click();
  await expect(toast(page, "status", KEPT)).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  const { rows } = await db.query(
    "SELECT noticed_at, kept_until > now() + interval '364 days' AS year FROM customer_retention WHERE shop_id = $1 AND customer_id <> $2",
    [t.shopId, gone],
  );
  expect(rows).toEqual([{ noticed_at: null, year: true }]);
});

test("more than ten: the ten erased first, and how many there are", async ({
  page,
}) => {
  const t = await arrange.team("vencidosdiez");
  for (let i = 1; i <= 12; i += 1)
    await due(t, `Cliente Viejo ${String(i).padStart(2, "0")}`, 13 - i);
  await signIn(page, t.owner.email);
  await page.goto("/app");
  await expect(list(page).getByRole("listitem")).toHaveCount(10);
  await expect(list(page)).toContainText(
    "Se muestran los 10 que se borran primero, de 12.",
  );
  await expect(row(page, "Cliente Viejo 01")).toBeVisible();
  await expect(row(page, "Cliente Viejo 11")).toHaveCount(0);
});
