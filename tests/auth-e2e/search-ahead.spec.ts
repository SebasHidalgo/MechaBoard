import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Team } from "../support/damages";
import { expect, test } from "../support/test";
import { mobile, plateOf, serial } from "../support/unique";

// F2-K: a search waits 200 ms after the last key, held here by the clock; what the person taps meanwhile opens, and a late search never takes them back.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written } = arranged(db);

const customer = (t: Team, name: string) =>
  written(
    t.owner,
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [t.shopId, name, `+506${mobile()}`],
  );
const vehicle = (t: Team, owner: string, plate: string) =>
  written(
    t.owner,
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, owner, plate],
  );

// What the page asks of the server for a tap waits until let go, as on a slow phone.
async function slow(page: Page, asks: (url: URL, method: string) => boolean) {
  let go = () => {};
  const held = new Promise<void>((done) => (go = done));
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (asks(new URL(r.url()), r.method())) await held;
    await route.continue().catch(() => {});
  });
  return () => go();
}
const pause = (page: Page) => page.clock.pauseAt(new Date(Date.now() + 60_000));
const clients = (page: Page) =>
  page.getByRole("searchbox", { name: "Buscar por placa, nombre o teléfono" });
const plateBox = (page: Page) =>
  page.getByRole("searchbox", { name: "Placa del vehículo" });

test("Clientes: a result tapped before the search goes opens, however slow; Back finds the search as typed", async ({
  page,
}) => {
  const t = await team("toque");
  const marta = (await customer(t, "Marta Ñ Toque"))!;
  await signIn(page, t.reception.email);
  await page.clock.install();
  await page.goto("/app/clientes");
  await clients(page).fill("marta");
  await page.clock.runFor(1_000);
  await expect(page).toHaveURL(/\?q=marta$/);
  const row = page.getByRole("link", { name: /Marta Ñ Toque/ });
  await expect(row).toBeVisible();
  await pause(page);
  const go = await slow(
    page,
    (url, method) =>
      method === "GET" && url.pathname === `/app/clientes/${marta}`,
  );
  await clients(page).fill("marta ñ");
  await row.click();
  await page.clock.runFor(1_000);
  go();
  await page.clock.resume();
  await expect(page).toHaveURL(new RegExp(`/app/clientes/${marta}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: "Marta Ñ Toque" }),
  ).toBeVisible();
  await page.goBack();
  await expect(clients(page)).toHaveValue(/^marta/);
  await expect
    .poll(async () => [
      new URL(page.url()).searchParams.get("q"),
      await clients(page).inputValue(),
    ])
    .toEqual(["marta ñ", "marta ñ"]);
});

test("Clientes: «Agregarlo como cliente» right after typing takes the box as typed", async ({
  page,
}) => {
  const t = await team("agregarlo");
  await signIn(page, t.reception.email);
  await page.clock.install();
  await page.goto("/app/clientes");
  await clients(page).fill("Begoña Núñ");
  await page.clock.runFor(1_000);
  const add = page.getByRole("link", { name: "Agregarlo como cliente" });
  await expect(add).toBeVisible();
  await pause(page);
  await clients(page).fill("Begoña Núñez");
  await add.click();
  await page.clock.runFor(1_000);
  await page.clock.resume();
  await expect(page).toHaveURL(/\/app\/clientes\/nuevo/);
  await expect(
    page.getByRole("textbox", { name: "Nombre completo", exact: true }),
  ).toHaveValue("Begoña Núñez");
});

test("Recibir: «Sí, es este» before the search goes starts that vehicle's reception; «Agregar vehículo» takes the plate as typed", async ({
  page,
}) => {
  const t = await team("recibirya");
  const plate = plateOf("ZÑ");
  await vehicle(t, (await customer(t, "Rosa Ñ Ya"))!, plate);
  await signIn(page, t.reception.email);
  await page.clock.install();
  await page.goto("/app/recibir");
  await plateBox(page).fill(plate);
  await page.clock.runFor(1_000);
  const yes = page.getByRole("button", { name: "Sí, es este" });
  await expect(yes).toBeVisible();
  await pause(page);
  const go = await slow(page, (_, method) => method === "POST");
  await plateBox(page).fill(`${plate}7`);
  await yes.click();
  await page.clock.runFor(1_000);
  go();
  await page.clock.resume();
  await expect(page).toHaveURL(
    /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=2$/,
  );

  const fresh = `YÑ${serial().slice(0, 4)}`;
  await page.goto("/app/recibir");
  await plateBox(page).fill(fresh);
  await page.clock.runFor(1_000);
  const add = page.getByRole("link", { name: "Agregar vehículo" });
  await expect(add).toBeVisible();
  await page.clock.pauseAt(new Date(Date.now() + 600_000));
  await plateBox(page).fill(`${fresh}5`);
  await add.click();
  await page.clock.runFor(1_000);
  await page.clock.resume();
  await expect(
    page.getByRole("textbox", { name: "Placa", exact: true }),
  ).toHaveValue(`${fresh.slice(0, 2)}-${fresh.slice(2)}5`);
});

test("a link held by «¿Salir sin guardar?» drops no search: kept on the form, the results are the ones typed", async ({
  page,
}) => {
  const t = await team("seguir");
  await customer(t, "Nora Ñ Seguir");
  await signIn(page, t.reception.email);
  await page.clock.install();
  await page.goto("/app/recibir");
  await plateBox(page).fill(`WÑ${serial().slice(0, 4)}`);
  await page.clock.runFor(1_000);
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  // Something of the vehicle typed: leaving asks first.
  await page
    .getByRole("textbox", { name: "Placa", exact: true })
    .fill(plateOf("WW"));
  const find = page.getByRole("searchbox", { name: /dueño/i });
  await expect(find).toBeVisible();
  await pause(page);
  await find.fill("nora");
  await page
    .getByRole("link", { name: "Cancelar" })
    .filter({ visible: true })
    .first()
    .click({ timeout: 10_000 });
  await page.clock.resume();
  await page.getByRole("button", { name: "Seguir editando" }).click();
  await expect(page.getByText("Nora Ñ Seguir")).toBeVisible();
});

test("«Cambiar dueño»: a link tapped before the owner's search goes opens, however slow", async ({
  page,
}) => {
  const t = await team("salir");
  const car = (await vehicle(
    t,
    (await customer(t, "Nora Ñ Salir"))!,
    plateOf("XÑ"),
  ))!;
  await signIn(page, t.reception.email);
  await page.clock.install();
  await page.goto(`/app/vehiculos/${car}/dueno`);
  const find = page.getByRole("searchbox", { name: /dueño/i });
  await expect(find).toBeVisible();
  await pause(page);
  const go = await slow(
    page,
    (url, method) => method === "GET" && url.pathname === "/app/clientes",
  );
  await find.fill("nora");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Clientes" })
    .filter({ visible: true })
    .first()
    .click();
  await page.clock.runFor(1_000);
  go();
  await page.clock.resume();
  await expect(page).toHaveURL(/\/app\/clientes$/);
});
