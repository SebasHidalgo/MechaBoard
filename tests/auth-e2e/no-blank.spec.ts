import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import pg from "pg";
import { signedInAdmin } from "../support/admin";
import { createAccount, named, signIn } from "../support/auth";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { mobile, plateOf, stamp } from "../support/unique";

// F2-F5: without scripts a page that redirects, is not found or is for another role still answers, never a blank page.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const NOT_FOUND = "No encontramos esa página";

async function account(tag: string) {
  const email = `blanco-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, `Persona Ñ ${tag}`);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id };
}

// As the database's owner, by the shop's owner (the trail's actor).
async function written(by: string, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [by]);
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

// A shop whose owner has a customer, a vehicle and a draft at step 2.
async function shop() {
  const o = await account("duena");
  const { id: shopId } = await shopWithOwner(o.id, {
    name: "Taller Ñ Sin Blanco",
    canton: "103",
    phone: "2222-3333",
  });
  const customer = await written(
    o.id,
    `INSERT INTO customers (shop_id, kind, name, phone)
     VALUES ($1, 'person', 'Ana Ñ Blanco', $2) RETURNING id`,
    [shopId, `+506${mobile()}`],
  );
  const vehicle = await written(
    o.id,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
     VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
    [shopId, customer, plateOf("BL")],
  );
  const draft = await written(
    o.id,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [shopId, vehicle],
  );
  await written(
    o.id,
    "UPDATE receptions SET step = 2 WHERE id = $1 RETURNING id",
    [draft],
  );
  return { owner: o, shopId, draft };
}

const noScripts = (page: Page) =>
  page.route("**/_next/static/chunks/**/*.js", (r) => r.abort());

test("a page that is not found says so, without scripts", async ({ page }) => {
  const { owner } = await shop();
  await signIn(page, owner.email);
  await noScripts(page);
  const gone = randomUUID();
  for (const path of [
    `/app/clientes/${gone}`,
    "/app/clientes/no-es-un-id",
    `/app/clientes/${gone}/editar`,
    `/app/clientes/${gone}/vehiculos/nuevo`,
    `/app/vehiculos/${gone}`,
    `/app/vehiculos/${gone}/editar`,
    `/app/vehiculos/${gone}/dueno`,
    "/app/no-existe",
    // Administración for anyone not on its list does not exist.
    "/admin",
    "/admin/seguridad",
    "/admin/verificar",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: NOT_FOUND }),
      path,
    ).toBeVisible();
    // Not on Administración's list: its tab names no section either (R11).
    if (path.startsWith("/admin"))
      await expect(page, path).toHaveTitle(/^Página no encontrada · /);
  }
});

test("a page that redirects takes the browser there, without scripts", async ({
  page,
}) => {
  const { owner, draft } = await shop();
  await signIn(page, owner.email);
  await noScripts(page);
  const resume = `/app/recibir?recepcion=${draft}&paso=3`;
  // The address landed on, compared whole: its path and its query.
  const at = (to: string) => (url: URL) =>
    `${url.pathname}${url.search}` === to;
  for (const [path, to] of [
    // No step, a step not reached yet, one that does not exist: where the draft stopped.
    [`/app/recibir?recepcion=${draft}`, resume],
    [`/app/recibir?recepcion=${draft}&paso=4`, resume],
    [`/app/recibir?recepcion=${draft}&paso=9`, resume],
    // The choice without scripts when no save met another's: the step.
    [`${resume}&conflicto=1`, resume],
    // An old address (next.config.ts), then the draft's own.
    [`/app/recibir/${draft}`, resume],
    // An unknown plate's form with no plate: Recibir.
    ["/app/recibir?agregar=1", "/app/recibir"],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(at(to));
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
      path,
    ).toBeVisible();
  }
  // The page that sends the browser on says where, over «Seguir»: read by the browser itself, which follows nothing.
  const sends = await page.evaluate(
    (address) => fetch(address).then((answer) => answer.text()),
    `/app/recibir?recepcion=${draft}`,
  );
  expect(sends).toContain("Lo llevamos a la recepción, al paso donde quedó.");
  // A draft that is gone: Recibir, saying so.
  await page.goto(`/app/recibir?recepcion=${randomUUID()}&paso=2`);
  await expect(page).toHaveURL(/\/app\/recibir\?aviso=recepcion-no-esta$/);
  await expect(page.getByText("Esa recepción ya no está")).toBeVisible();
});

test("Administración's catalog: a group that is gone and the names with no make answer without scripts", async ({
  page,
}) => {
  await signedInAdmin(page, db, `blanco-admin+${stamp()}@mechaboard.test`);
  await noScripts(page);
  for (const gone of [randomUUID(), "no-es-un-id"]) {
    await page.goto(`/admin/catalogo/${gone}`);
    await expect(
      page.getByRole("heading", { level: 1, name: NOT_FOUND }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Ver el catálogo" }),
    ).toHaveAttribute("href", "/admin/catalogo");
  }
  const names = "/admin/catalogo/nombres";
  const sends = await page.evaluate(
    (address) => fetch(address).then((answer) => answer.text()),
    names,
  );
  expect(sends).toContain("Lo llevamos a la primera marca que falta.");
  await page.goto(names);
  await expect(page).toHaveURL(/\/admin\/catalogo\/nombres\?marca=.+/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Catálogo" }),
  ).toBeVisible();
});

test("signed out, or for another role, a page still answers without scripts", async ({
  page,
}) => {
  const { shopId } = await shop();
  await noScripts(page);
  await page.goto("/app/clientes");
  await expect(page).toHaveURL(/\/entrar\?next=%2Fapp%2Fclientes$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const mechanic = await account("mecanico");
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
    [shopId, mechanic.id],
  );
  await page.unrouteAll();
  await signIn(page, mechanic.email);
  await noScripts(page);
  for (const [path, says] of [
    ["/app/recibir", "Recibir es para"],
    ["/app/clientes", "Clientes es para"],
    ["/app/ajustes/equipo", "Esta sección es para"],
  ]) {
    await page.goto(path);
    await expect(page.getByText(says).first(), path).toBeVisible();
  }
});
