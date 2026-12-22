import { randomInt } from "node:crypto";
import type { Page } from "@playwright/test";
import pg from "pg";
import { receptionNumber } from "../../src/lib/acceptance";
import { correctHref } from "../../src/lib/corrections";
import { plateShown } from "../../src/lib/customer-display";
import { signIn } from "../support/auth";
import { arranged, type Team } from "../support/damages";
import { receiveAsOwner } from "../support/received";
import { literal } from "../support/regex";
import { expect, test } from "../support/test";

// The router keeps the routes left hidden in the document (cacheComponents): a form there and the one shown never share an id (F2-J4).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);

const phone = () => `+5068${randomInt(1_000_000, 9_999_999)}`;
const plate = () => `DÑ${randomInt(100_000, 999_999)}`;
const NAME = "Iris Ñ Ids";

// A customer with two cars, written by the shop's owner.
async function household(t: Team) {
  const customer = await written(
    t.owner,
    `INSERT INTO customers (shop_id, kind, name, phone)
     VALUES ($1, 'person', $2, $3) RETURNING id`,
    [t.shopId, NAME, phone()],
  );
  const cars: { id: string; plate: string }[] = [];
  for (const p of [plate(), plate()]) {
    const id = await written(
      t.owner,
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [t.shopId, customer, p],
    );
    cars.push({ id: id!, plate: p });
  }
  return { customer: customer!, cars };
}

// A visit received at the counter, with its number as the pages write it.
async function visit(t: Team, vehicle: string) {
  const id = await written(
    t.owner,
    `INSERT INTO receptions (shop_id, vehicle_id, reported, odometer_km, fuel)
     VALUES ($1, $2, 'Ruido al frenar.', 52000, 2) RETURNING id`,
    [t.shopId, vehicle],
  );
  const { rows } = await receiveAsOwner(db, "id = $1", [id], {
    set: "damages = coalesce(damages, '[]')",
    returning: "number",
  });
  return { id: id!, number: receptionNumber(rows[0].number) };
}

const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name, exact: true })
    .filter({ visible: true });

// Once the scripts hold the page, a link is the router's: the page it leaves stays in the document.
const hydrated = (page: Page) =>
  page.waitForFunction(() =>
    Object.keys(document.querySelector("main form") ?? {}).some((k) =>
      k.startsWith("__reactProps"),
    ),
  );

// The ids the forms use (their own and their fields', those their labels and ARIA attributes name, a field's outside form) that more than one element carries.
const repeated = (page: Page) =>
  page.evaluate(() => {
    const used = new Set<string>();
    const refs = ["aria-describedby", "aria-labelledby", "aria-controls"];
    for (const form of document.querySelectorAll("form"))
      for (const el of [form, ...form.querySelectorAll("*")]) {
        if (el.id) used.add(el.id);
        if (el instanceof HTMLLabelElement && el.htmlFor) used.add(el.htmlFor);
        for (const ref of refs)
          for (const id of el.getAttribute(ref)?.split(/\s+/) ?? [])
            if (id) used.add(id);
      }
    for (const el of document.querySelectorAll("[form]"))
      used.add(el.getAttribute("form")!);
    const count = new Map<string, number>();
    for (const el of document.querySelectorAll("[id]"))
      count.set(el.id, (count.get(el.id) ?? 0) + 1);
    return [...used].filter((id) => (count.get(id) ?? 0) > 1).sort();
  });

// Both pages' forms are in the document, the one left hidden, and no id of theirs is there twice.
async function noIdTwice(page: Page, forms: string) {
  const both = page.locator(forms);
  await expect(both).toHaveCount(2);
  await expect(both.filter({ visible: true })).toHaveCount(1);
  expect(await repeated(page)).toEqual([]);
}

test("a customer's edit page left for «Agregar cliente»: one id each", async ({
  page,
}) => {
  const t = await team("ids-cliente");
  const { customer } = await household(t);
  await signIn(page, t.owner.email);
  await page.goto(`/app/clientes/${customer}/editar`);
  await hydrated(page);
  expect(await repeated(page)).toEqual([]);

  await nav(page, "Clientes").click();
  await expect(page).toHaveURL(/\/app\/clientes$/);
  await page.getByRole("link", { name: "Agregar cliente" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/nuevo$/);
  await expect(
    page.getByRole("button", { name: "Guardar cliente" }),
  ).toBeVisible();
  await noIdTwice(page, 'form:has([name="kind"])');
});

test("one vehicle's edit page left for another's: one id each", async ({
  page,
}) => {
  const t = await team("ids-vehiculo");
  const {
    cars: [first, second],
  } = await household(t);
  await signIn(page, t.owner.email);
  await page.goto(`/app/vehiculos/${first.id}/editar`);
  await hydrated(page);

  await page.getByRole("link", { name: "Cancelar" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/vehiculos/${first.id}$`));
  await page.getByRole("link", { name: NAME }).first().click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
  await page
    .getByRole("link", {
      name: new RegExp(literal(plateShown(second.plate, false))),
    })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/vehiculos/${second.id}$`));
  await page.getByRole("link", { name: "Editar vehículo" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/app/vehiculos/${second.id}/editar$`),
  );
  await expect(
    page.getByRole("button", { name: "Guardar cambios" }),
  ).toBeVisible();
  await noIdTwice(page, 'form:has([name="plate"])');
});

test("a received reception's «Corregir los daños visibles» left, through Inicio's «En curso», for Recibir's same step: one id each", async ({
  page,
}) => {
  const t = await team("ids-paso");
  const received = await draft(t);
  await receiveAsOwner(db, "id = $1", [received.id], {
    set: "damages = '[]'",
  });
  const open = await draft(t);
  await signIn(page, t.owner.email);
  await page.goto(correctHref(received.id, 5));
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Corregir los daños visibles",
    }),
  ).toBeVisible();
  await hydrated(page);

  await nav(page, "Inicio").click();
  await expect(page).toHaveURL(/\/app$/);
  await page
    .getByRole("region", { name: "En curso" })
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(new RegExp(`recepcion=${open.id}&paso=5$`));
  await expect(
    page.getByRole("heading", { level: 2, name: "Daños visibles" }),
  ).toBeVisible();
  await noIdTwice(page, 'form:has([name="noDamage"])');
});

test("one reception's «Poner fecha estimada» left for another's: one id each", async ({
  page,
}) => {
  const t = await team("ids-fecha");
  const {
    cars: [first, second],
  } = await household(t);
  const one = await visit(t, first.id);
  const two = await visit(t, second.id);
  await signIn(page, t.owner.email);
  await page.goto(`/app/recepciones/${one.id}/fecha`);
  await hydrated(page);

  await page.getByRole("link", { name: `Recepción ${one.number}` }).click();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${one.id}$`));
  await page.getByRole("link", { name: NAME }).first().click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
  await page
    .getByRole("region", { name: "Historial" })
    .getByRole("link", { name: two.number, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${two.id}$`));
  await page.getByRole("link", { name: "Poner fecha estimada" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${two.id}/fecha$`));
  await expect(page.getByRole("textbox", { name: "Fecha" })).toBeVisible();
  await noIdTwice(page, 'form:has([name="date"])');
});
