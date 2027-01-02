import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Person } from "../support/damages";
import { hears } from "../support/live";
import { ordersOf } from "../support/orders";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Who has an order, as other people change it (docs/realtime.md; docs/f3.md, F3-C): in every open window, and never under what someone is choosing.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written } = arranged(db);
const orders = ordersOf(db, written);

async function as(browser: Browser, who: Person) {
  const page = await (
    await browser.newContext({
      ...test.info().project.use,
      viewport: { width: 1440, height: 900 },
    })
  ).newPage();
  await signIn(page, who.email);
  return page;
}
const card = (page: Page, o: { id: string }) =>
  page
    .getByRole("region", { name: "Pizarra" })
    .locator(`[data-order="${o.id}"]`);
const charge = (page: Page) =>
  page.locator("dl > div").filter({
    has: page.locator("dt", { hasText: /^A cargo$/ }),
  });

test("given, taken and left: on «Mías», on the whole board and on the order's page, in every window at once", async ({
  browser,
}) => {
  const t = await team("asigvivo");
  const o = await orders.open(t);
  const mechanic = await as(browser, t.mechanic);
  const wall = await as(browser, t.owner);
  await mechanic.goto("/app");
  await wall.goto("/app");
  await expect(
    mechanic.getByText("Usted no tiene órdenes a cargo", { exact: true }),
  ).toBeVisible();
  await expect(card(wall, o)).toContainText("Sin asignar");
  for (const page of [mechanic, wall]) await hears(page, ":customers");

  const lucia = await as(browser, t.reception);
  await lucia.goto(`${o.at}/asignar`);
  await lucia.locator("label").filter({ hasText: t.mechanic.name }).click();
  await lucia.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(charge(lucia)).toContainText(t.mechanic.name);
  await expect(card(wall, o)).toContainText(t.mechanic.name);
  await expect(
    mechanic.getByRole("list", { name: "Columnas de la pizarra" }),
  ).toBeVisible();
  await expect(card(mechanic, o)).toContainText(t.mechanic.name);

  // Its page, open on the mechanic's side, as the office takes it away: no button that would be refused.
  await mechanic.goto(o.at);
  await hears(mechanic, ":customers");
  await expect(
    mechanic.getByRole("button", { name: "Empezar diagnóstico" }),
  ).toBeVisible();
  await orders.assign(t, o.id, t.owner);
  await expect(charge(mechanic)).toContainText(t.owner.name);
  await expect(
    mechanic.getByRole("button", { name: "Empezar diagnóstico" }),
  ).toHaveCount(0);
  await expect(card(wall, o)).toContainText(t.owner.name);
});

test("someone leaves the shop: their orders are «Sin asignar» in the windows open", async ({
  browser,
}) => {
  const t = await team("salevivo");
  const o = await orders.open(t, { to: t.mechanic });
  const wall = await as(browser, t.reception);
  await wall.goto("/app");
  await expect(card(wall, o)).toContainText(t.mechanic.name);
  await hears(wall, ":customers");
  await written(
    t.owner,
    "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2 RETURNING id",
    [t.shopId, t.mechanic.id],
  );
  await expect(card(wall, o)).toContainText("Sin asignar");
});

test("chosen here while another person gives it to someone: it is said, nothing is written over it, and the choice stays", async ({
  browser,
}) => {
  const t = await team("asigmedio");
  const o = await orders.open(t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(`${o.at}/asignar`);
  await hears(lucia, ":customers");
  const mine = lucia.getByRole("radio", { name: t.mechanic.name });
  await lucia.locator("label").filter({ hasText: t.mechanic.name }).click();
  await expect(mine).toBeChecked();

  // A move that leaves it with nobody is no conflict.
  await orders.move(t, o.id, "diagnostico");
  await expect
    .poll(() => lucia.locator('input[name="revision"]').first().inputValue())
    .toBe("2");
  await expect(mine).toBeChecked();
  const notice = lucia.getByText("Alguien cambió quién la tiene");
  await expect(notice).toHaveCount(0);

  await orders.assign(t, o.id, t.owner, t.admin);
  await expect(notice).toBeVisible();
  await expect(
    lucia.getByText(`Ahora la tiene ${t.owner.name}.`),
  ).toBeVisible();
  await expect(mine).toBeChecked();
  await lucia.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(
    toast(
      lucia,
      "alert",
      `${t.admin.name} se la asignó a ${t.owner.name}. Así está ahora.`,
      "warning",
    ),
  ).toBeVisible();
  await lucia
    .getByRole("button", { name: "Seguir con la orden como está" })
    .click();
  await expect(mine).toBeChecked();
  await lucia.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(charge(lucia)).toContainText(t.mechanic.name);
});

test("how many orders someone would leave goes up in Equipo as they are given", async ({
  browser,
}) => {
  const t = await team("cuantas");
  await orders.open(t, { to: t.mechanic });
  const more = await orders.open(t);
  const owner = await as(browser, t.owner);
  await owner.goto("/app/ajustes/equipo");
  await hears(owner, ":customers");
  const remove = owner.getByRole("button", {
    name: `Quitar a ${t.mechanic.name} del taller`,
  });
  await orders.assign(t, more.id, t.mechanic);
  await expect(async () => {
    await remove.click();
    const dialog = owner.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const said = await dialog.innerText();
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    expect(said).toContain("tiene 2 órdenes abiertas a cargo");
  }).toPass();
});
