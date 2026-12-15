import { randomInt } from "node:crypto";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { choose, expectReachable, sent, type How } from "../support/select";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";

// Every select of the app opens and picks as a person uses it: tapped on a phone, clicked on a computer, and by its keys (F2-F3).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

async function person(tag: string, name: string) {
  const email = `sel-${tag}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id, name };
}

async function shop(label: string) {
  const owner = await person(`${label}-d`, `Dueña ${label}`);
  const lucia = await person(`${label}-r`, `Lucía ${label}`);
  const { id: shopId } = await shopWithOwner(owner.id, {
    name: `Taller Ñ ${label}`,
    canton: "103",
    phone: "2222-3333",
  });
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'reception')",
    [shopId, lucia.id],
  );
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      owner.id,
    ]);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO customers (shop_id, kind, name, phone, has_whatsapp)
       VALUES ($1, 'person', 'Begoña Selecta', $2, true) RETURNING id`,
      [shopId, `+5068${randomInt(1_000_000, 9_999_999)}`],
    );
    await client.query("COMMIT");
    return { owner, lucia, shopId, customerId: rows[0].id };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const ways: How[] = ["pointer", "keyboard"];

test("the shop's, the team's and the history's selects", async ({ page }) => {
  test.setTimeout(240_000);
  const s = await shop(`eq${randomInt(1000)}`);
  await signIn(page, s.owner.email);

  for (const how of ways) {
    await page.goto("/app/ajustes");
    await choose(page, "Provincia", "Cartago", how);
    await choose(page, "Cantón", "Paraíso", how);
    await expect(sent(page, "province")).toHaveValue("3");
    await expect(sent(page, "canton")).toHaveValue("302");
    await choose(page, "Quién recibe el taller", s.lucia.name, how);
    await choose(page, "Usted queda como", /^Administra/, how);
    await expect(
      page.getByRole("combobox", { name: "Usted queda como" }),
    ).toContainText(/Administra/);

    await page.goto("/app/ajustes/equipo");
    await choose(page, "Rol de la persona invitada", "Mecánico", how);
    await expect(
      page.getByRole("combobox", { name: "Rol de la persona invitada" }),
    ).toContainText("Mecánico");
    const row = page
      .getByRole("list", { name: "Personas" })
      .getByRole("listitem")
      .filter({ hasText: s.lucia.name });
    const to = how === "pointer" ? /^Mecánic/ : /^Administra/;
    await choose(row, `Rol de ${s.lucia.name}`, to, how);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/pasa de Recepción a/);
    await dialog.getByRole("button", { name: "Sí, cambiar" }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => {
        const { rows } = await db.query<{ role: string }>(
          "SELECT role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
          [s.shopId, s.lucia.id],
        );
        return rows[0]?.role;
      })
      .toBe(how === "pointer" ? "mechanic" : "admin");

    await page.goto("/app/ajustes/equipo/historial");
    await choose(page, "Registros por página", "10", how);
    await expect(page).toHaveURL(/mostrar=10/);
    await db.query(
      "UPDATE memberships SET role = 'reception' WHERE shop_id = $1 AND profile_id = $2",
      [s.shopId, s.lucia.id],
    );
  }
});

test("a customer's and a vehicle's selects", async ({ page }) => {
  test.setTimeout(240_000);
  const s = await shop(`cv${randomInt(1000)}`);
  await signIn(page, s.owner.email);
  for (const how of ways) {
    await page.goto("/app/clientes/nuevo");
    await choose(page, "Tipo", "Pasaporte", how);
    await expect(sent(page, "idType")).toHaveValue("passport");

    await page.goto(`/app/clientes/${s.customerId}/vehiculos/nuevo`);
    await choose(page, "Tipo de vehículo", /^Pickup/, how);
    await expect(sent(page, "type")).toHaveValue("pickup");
    await choose(page, /^Marca/, "Toyota", how);
    await choose(page, /^Modelo/, "Hilux", how);
    await choose(page, /^Color/, "Rojo", how);
    await choose(page, /^Combustible/, "Diésel", how);
    await expect(page.locator("input[name=make]")).toHaveValue("Toyota");
    await expect(page.locator("input[name=model]")).toHaveValue("Hilux");
    await expect(sent(page, "color")).toHaveValue("red");
    await expect(sent(page, "fuel")).toHaveValue("diesel");
  }
});

// The year's picker as the Select's list (F2-F4): every year where a person taps it, the field low in the window, over Recibir's bar too.
test("the year picker opens where every year can be tapped, in each vehicle form", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const s = await shop(`an${randomInt(1000)}`);
  await signIn(page, s.owner.email);
  // The picker's first page: the last year allowed (next year) and the eleven before it.
  const last = new Date().getFullYear() + 1;
  for (const path of [
    `/app/clientes/${s.customerId}/vehiculos/nuevo`,
    `/app/recibir?placa=BÑT${randomInt(100, 999)}&agregar=1`,
  ]) {
    await page.goto(path);
    const year = page.getByRole("textbox", { name: /^Año/ });
    const open = page.getByRole("button", { name: "Elegir el año" });
    await expect(open).toBeVisible();
    // A year already chosen in the first row: the focus goes there, and the rows under it must show too.
    await year.fill(String(last - 11));
    await year.evaluate((el) =>
      scrollBy(0, el.getBoundingClientRect().bottom - (innerHeight - 130)),
    );
    await expectReachable(open);
    const box = (await open.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const grid = page.getByRole("dialog", { name: "Elegir el año" });
    await expect(grid).toBeVisible();
    for (const b of await grid.getByRole("button").all())
      if (await b.isEnabled()) await expectReachable(b);
    await grid.getByRole("button", { name: String(last), exact: true }).click();
    await expect(year).toHaveValue(String(last));
    await expect(grid).toBeHidden();
  }
});
