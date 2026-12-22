import { randomInt } from "node:crypto";
import type { Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { choose, sent, skin } from "../support/select";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Every form shows what was saved when it is opened again in the app, without a reload (F2-G3; docs/forms.md, "What a form shows").
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const mobile = () => `8${randomInt(1_000_000, 9_999_999)}`;
const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;

async function person(tag: string, name: string) {
  const email = `saved-${tag}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id, name };
}
async function shop(tag: string) {
  const owner = await person(tag, `Dueña ${tag}`);
  const { id: shopId } = await shopWithOwner(owner.id, {
    name: `Taller ${tag}`,
    canton: "103",
    phone: "2222-3333",
  });
  return { owner, shopId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

// As the database's owner, by the shop's owner (the trail's actor).
async function written(s: Shop, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      s.owner.id,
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
const customer = (s: Shop, name: string) =>
  written(
    s,
    `INSERT INTO customers (shop_id, kind, name, phone)
     VALUES ($1, 'person', $2, $3) RETURNING id`,
    [s.shopId, name, `+506${mobile()}`],
  );
const vehicle = (s: Shop, owner: string, plate: string) =>
  written(
    s,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year)
     VALUES ($1, $2, $3, 'pickup', 'toyota', 'toyota-hilux', 2018) RETURNING id`,
    [s.shopId, owner, plate],
  );

// A link of the app's own, wherever it shows at this width (the tab bar or the top bar).
const go = (page: Page, name: string) =>
  page
    .getByRole("link", { name, exact: true })
    .filter({ visible: true })
    .first()
    .click();
const field = (page: Page, label: string | RegExp) =>
  page.getByLabel(label).filter({ visible: true });

test("a customer's edit shows the saved name, phone, identification and notes when opened again", async ({
  page,
}) => {
  const s = await shop("cli");
  const id = await customer(s, "Ana Ñ Antes");
  await signIn(page, s.owner.email);
  await page.goto(`/app/clientes/${id}`);
  await go(page, "Editar cliente");
  await field(page, "Nombre completo").fill("Ana Ñ Después");
  const phone = mobile();
  await field(page, "Teléfono").fill(phone);
  await choose(page, "Tipo", "Pasaporte");
  await field(page, "Número").fill("AB123456");
  await field(page, /^Notas/).fill("Guardado después.");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  await go(page, "Editar cliente");
  await expect(page).toHaveURL(`/app/clientes/${id}/editar`);
  await expect(field(page, "Nombre completo")).toHaveValue("Ana Ñ Después");
  await expect(field(page, "Teléfono")).toHaveValue(shown(phone));
  await expect(skin(page, "Tipo")).toHaveText("Pasaporte");
  await expect(field(page, /^Notas/)).toHaveValue("Guardado después.");
});

test("a vehicle's edit shows the saved type, make, model and year when opened again", async ({
  page,
}) => {
  const s = await shop("veh");
  const id = await vehicle(s, await customer(s, "Ana Ñ"), "BÑR490");
  await signIn(page, s.owner.email);
  await page.goto(`/app/vehiculos/${id}`);
  await go(page, "Editar vehículo");
  const type = skin(page, "Tipo de vehículo");
  await expect(type).toHaveText("Pickup");
  await choose(page, "Tipo de vehículo", "Motocicleta");
  const make = page.getByRole("combobox", { name: /^Marca/ });
  await make.fill("Honda");
  await page.getByRole("option", { name: "Honda", exact: true }).click();
  const model = page.getByRole("combobox", { name: /^Modelo/ });
  await model.fill("XR150L");
  await page.getByRole("option", { name: "XR150L", exact: true }).click();
  await page.getByRole("textbox", { name: /^Año/ }).fill("2022");
  await choose(page, /^Color/, "Azul");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  await go(page, "Editar vehículo");
  await expect(page).toHaveURL(`/app/vehiculos/${id}/editar`);
  await expect(type).toHaveText("Motocicleta");
  await expect(make).toHaveValue("Honda");
  await expect(model).toHaveValue("XR150L");
  await expect(page.getByRole("textbox", { name: /^Año/ })).toHaveValue("2022");
  await expect(skin(page, /^Color/)).toHaveText("Azul");
});

test("«Cambiar dueño» opened again knows the new owner", async ({ page }) => {
  const s = await shop("due");
  const ana = await customer(s, "Ana Ñ Vende");
  await customer(s, "Ana Ñ Compra");
  const id = await vehicle(s, ana, "BÑR491");
  await signIn(page, s.owner.email);
  await page.goto(`/app/vehiculos/${id}`);
  await go(page, "Cambiar dueño");
  const search = page.getByLabel("Buscar al nuevo dueño");
  const found = page.getByRole("list", { name: "Clientes encontrados" });
  await expect(async () => {
    await search.fill("");
    await search.fill("ana");
    await expect(page).toHaveURL(/\?q=ana$/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await found.getByRole("button", { name: /Ana Ñ Compra/ }).click();
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  await go(page, "Cambiar dueño");
  await expect(page).toHaveURL(`/app/vehiculos/${id}/dueno`);
  await expect(
    page.getByText("Placa BÑR-491, ahora de Ana Ñ Compra."),
  ).toBeVisible();
  await expect(async () => {
    await search.fill("");
    await search.fill("ana");
    await expect(page).toHaveURL(/\?q=ana$/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await expect(
    found.getByRole("listitem").filter({ hasText: "Ana Ñ Compra" }),
  ).toContainText("Es el dueño ahora");
});

test("Ajustes shows the shop's saved data, and Equipo the role just changed, when opened again", async ({
  page,
}) => {
  const s = await shop("aju");
  const toño = await person("aju-m", "Toño Ñ Rol");
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
    [s.shopId, toño.id],
  );
  await signIn(page, s.owner.email);
  await page.goto("/app/ajustes");
  await field(page, "Nombre del taller").fill("Taller Ñ Guardado");
  await choose(page, "Provincia", "Cartago");
  await choose(page, "Cantón", "Paraíso");
  await field(page, /Teléfono del taller/).fill("2551-2222");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Datos del taller guardados.")).toBeVisible();
  await go(page, "Inicio");
  await expect(page).toHaveURL(/\/app$/);
  await go(page, "Ajustes");
  await expect(field(page, "Nombre del taller")).toHaveValue(
    "Taller Ñ Guardado",
  );
  await expect(skin(page, "Provincia")).toHaveText("Cartago");
  await expect(skin(page, "Cantón")).toHaveValue("Paraíso");
  await expect(sent(page, "canton")).toHaveValue("302");
  await expect(field(page, /Teléfono del taller/)).toHaveValue("2551-2222");
  // Saved from another session while the page was out of sight: the next visit shows it too.
  await go(page, "Inicio");
  await expect(page).toHaveURL(/\/app$/);
  await written(s, "UPDATE shops SET name = $2 WHERE id = $1 RETURNING id", [
    s.shopId,
    "Taller Ñ Otra Sesión",
  ]);
  await go(page, "Ajustes");
  await expect(field(page, "Nombre del taller")).toHaveValue(
    "Taller Ñ Otra Sesión",
  );

  await go(page, "Ver el equipo");
  const row = page.getByRole("listitem").filter({ hasText: "Toño Ñ Rol" });
  await choose(row, "Rol de Toño Ñ Rol", "Recepción");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, cambiar" })
    .click();
  await expect(page.getByText("Rol de Toño Ñ Rol cambiado.")).toBeVisible();
  await go(page, "Inicio");
  await expect(page).toHaveURL(/\/app$/);
  await go(page, "Ajustes");
  await expect(page).toHaveURL(/\/app\/ajustes$/);
  await go(page, "Ver el equipo");
  await expect(skin(row, "Rol de Toño Ñ Rol")).toHaveText("Recepción");
});

test("Mi perfil shows the saved name, phone and role's form when opened again", async ({
  page,
}) => {
  const s = await shop("per");
  await signIn(page, s.owner.email);
  const menu = page.getByLabel(/Su cuenta/);
  await page.goto("/app");
  await menu.click();
  await go(page, "Mi perfil");
  await field(page, "Nombre y apellido").fill("Dueña Ñ Guardada");
  const phone = mobile();
  await field(page, /^Teléfono/).fill(phone);
  await page.getByRole("radio", { name: "Dueño" }).check({ force: true });
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  await go(page, "Inicio");
  await expect(page).toHaveURL(/\/app$/);
  await menu.click();
  await go(page, "Mi perfil");
  await expect(field(page, "Nombre y apellido")).toHaveValue(
    "Dueña Ñ Guardada",
  );
  await expect(field(page, /^Teléfono/)).toHaveValue(shown(phone));
  await expect(page.getByRole("radio", { name: "Dueño" })).toBeChecked();
  // Saved from another session while the page was out of sight: the next visit shows it too.
  await go(page, "Inicio");
  await expect(page).toHaveURL(/\/app$/);
  await written(s, "UPDATE profiles SET name = $2 WHERE id = $1 RETURNING id", [
    s.owner.id,
    "Dueña Ñ Otra Sesión",
  ]);
  await menu.click();
  await go(page, "Mi perfil");
  await expect(field(page, "Nombre y apellido")).toHaveValue(
    "Dueña Ñ Otra Sesión",
  );
});

test("a reception's step shows what was saved when it is opened again", async ({
  page,
}) => {
  const s = await shop("rec");
  const car = await vehicle(s, await customer(s, "Ana Ñ Recibe"), "BÑR492");
  const draft = await written(
    s,
    "INSERT INTO receptions (shop_id, vehicle_id, step) VALUES ($1, $2, 2) RETURNING id",
    [s.shopId, car],
  );
  await signIn(page, s.owner.email);
  await page.goto(`/app/recibir?recepcion=${draft}&paso=3`);
  const reported = page.getByRole("textbox", {
    name: "Lo que dice el cliente",
    exact: true,
  });
  await reported.fill("Frenos, guardado.");
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page).toHaveURL(/paso=4$/);
  const km = page.getByRole("textbox", { name: "Kilometraje", exact: true });
  await km.fill("45300");
  // The fuel is required too (R8, F2-H3).
  await page.getByText("½", { exact: true }).click();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page).toHaveURL(/paso=5$/);
  // Out of Recibir and back to the draft from Inicio's «En curso».
  await page.getByRole("link", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page
    .getByRole("region", { name: "En curso" })
    .getByRole("link", { name: /BÑR-492/ })
    .click();
  await expect(page).toHaveURL(/paso=5$/);
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(page).toHaveURL(/paso=4$/);
  await expect(km).toHaveValue("45 300");
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(reported).toHaveValue("Frenos, guardado.");
});
