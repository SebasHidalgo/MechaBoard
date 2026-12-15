import { randomInt } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { liveDoor, nudge } from "../support/live";
import { choose } from "../support/select";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// F2-F5: a person's action always goes out while a live update is fetched; it waits behind it, working, and is never dropped (docs/realtime.md).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

type Owner = { email: string; id: string; shopId: string };
async function owner(tag: string): Promise<Owner> {
  const email = `acciones-${tag}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
  await createAccount(email);
  await named(email, `Dueña ${tag}`);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  const { id: shopId } = await shopWithOwner(rows[0].id, {
    name: `Taller Ñ ${tag}`,
    canton: "103",
    phone: "2222-3333",
  });
  return { email, id: rows[0].id, shopId };
}

// As the database's owner, by the shop's owner (the trail's actor).
async function written(by: Owner, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      by.id,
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
const customer = (o: Owner, name: string) =>
  written(
    o,
    `INSERT INTO customers (shop_id, kind, name, phone, has_whatsapp)
     VALUES ($1, 'person', $2, $3, true) RETURNING id`,
    [o.shopId, name, `+5068${randomInt(1_000_000, 9_999_999)}`],
  );

// The fetch is at the door when the person presses; slow, it stays there a while, and their action waits, working.
async function during(
  page: Page,
  person: string,
  pace: "fast" | "slow",
  press: () => Promise<void>,
  working?: Locator,
) {
  const door = await liveDoor(page);
  await nudge(db, person);
  await door.arrived();
  await press();
  if (pace === "slow") {
    if (working) await expect(working).toHaveAttribute("aria-busy", "true");
    await page.waitForTimeout(2_000);
    if (working) await expect(working).toHaveAttribute("aria-busy", "true");
    expect(door.mine).toEqual([]);
  }
  await door.release();
  return door;
}

for (const pace of ["fast", "slow"] as const) {
  test(`an invitation sent while a live update is fetched goes out (${pace})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const o = await owner(`inv-${pace}`);
    await signIn(page, o.email);
    await page.goto("/app/ajustes/equipo");
    await choose(page, "Rol de la persona invitada", "Mecánico");
    const email = `inv-${pace}+${Date.now()}@mechaboard.test`;
    await page.getByLabel("Correo de la persona").fill(email);
    await expect(page.getByLabel("Correo de la persona")).toHaveValue(email);
    const send = page.getByRole("button", {
      name: /^(Enviar invitación|Enviando…)$/,
    });
    const door = await during(page, o.id, pace, () => send.click(), send);
    await expect(
      toast(page, "status", `Invitación enviada a ${email}.`),
    ).toBeVisible();
    expect(door.mine).toEqual(["/app/ajustes/equipo"]);
  });

  test(`a reception step's «Seguir» pressed while a live update is fetched saves and goes on (${pace})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const o = await owner(`paso-${pace}`);
    const c = await customer(o, `Ana Ñ Paso ${pace}`);
    const v = await written(
      o,
      `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
       VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
      [o.shopId, c, `AC${randomInt(100_000, 999_999)}`],
    );
    const r = await written(
      o,
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [o.shopId, v],
    );
    await written(
      o,
      "UPDATE receptions SET step = 2 WHERE id = $1 RETURNING id",
      [r],
    );
    await signIn(page, o.email);
    await page.goto(`/app/recibir?recepcion=${r}&paso=3`);
    await expect(page.getByText("Toque lo que reporta")).toBeVisible();
    const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
    await words.fill("Ruido al frenar");
    await expect(words).toHaveValue("Ruido al frenar");
    const next = page.getByRole("button", { name: /^(Seguir|Guardando…)$/ });
    const door = await during(page, o.id, pace, () => next.click(), next);
    await expect(page).toHaveURL(
      new RegExp(`/app/recibir\\?recepcion=${r}&paso=4$`),
    );
    const { rows } = await db.query(
      "SELECT reported FROM receptions WHERE id = $1",
      [r],
    );
    expect(rows).toEqual([{ reported: "Ruido al frenar" }]);
    expect(door.mine).toEqual(["/app/recibir"]);
  });

  test(`a customer's save pressed while a live update is fetched is saved (${pace})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const o = await owner(`cliente-${pace}`);
    const c = await customer(o, `Beto Ñ Cliente ${pace}`);
    await signIn(page, o.email);
    await page.goto(`/app/clientes/${c}/editar`);
    const name = page.locator("#name");
    await name.fill(`Beto Ñ Guardado ${pace}`);
    await expect(name).toHaveValue(`Beto Ñ Guardado ${pace}`);
    const save = page.getByRole("button", {
      name: /^(Guardar cambios|Guardando…)$/,
    });
    const door = await during(page, o.id, pace, () => save.click(), save);
    await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/app/clientes/${c}(\\?|$)`));
    const { rows } = await db.query(
      "SELECT name FROM customers WHERE id = $1",
      [c],
    );
    expect(rows).toEqual([{ name: `Beto Ñ Guardado ${pace}` }]);
    expect(door.mine).toEqual([`/app/clientes/${c}/editar`]);
  });

  test(`a confirmation's action pressed while a live update is fetched goes out (${pace})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const o = await owner(`dialogo-${pace}`);
    await signIn(page, o.email);
    await page.goto("/app/ajustes/equipo");
    await choose(page, "Rol de la persona invitada", "Mecánico");
    const email = `dialogo-${pace}+${Date.now()}@mechaboard.test`;
    await page.getByLabel("Correo de la persona").fill(email);
    await expect(page.getByLabel("Correo de la persona")).toHaveValue(email);
    await page.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(
      toast(page, "status", `Invitación enviada a ${email}.`),
    ).toBeVisible();
    const sheet = page.getByRole("dialog");
    const yes = sheet.getByRole("button", {
      name: /^(Sí, reenviar|Un momento…)$/,
    });
    const door = await during(
      page,
      o.id,
      pace,
      async () => {
        await page.getByRole("button", { name: "Reenviar" }).click();
        await yes.click();
      },
      yes,
    );
    await expect(
      toast(page, "status", `Invitación reenviada a ${email}.`),
    ).toBeVisible();
    expect(door.mine).toEqual(["/app/ajustes/equipo"]);
  });

  // CI's shared-computer:157 (F2-F5): the fetch that finds the person taken out answers while their save waits.
  test(`a save pressed while a live update finds the person taken out goes out and leaves the shop (${pace})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const o = await owner(`fuera-${pace}`);
    const email = `fuera-${pace}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
    await createAccount(email);
    await named(email, `Admin Ñ Fuera ${pace}`);
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM auth.users WHERE email = lower($1)",
      [email],
    );
    const me = rows[0].id;
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin')",
      [o.shopId, me],
    );
    await signIn(page, email);
    await page.goto("/app/ajustes");
    const phone = page.getByLabel(/Teléfono del taller/);
    await phone.fill("2551-0001");
    await expect(phone).toHaveValue("2551-0001");
    const save = page.getByRole("button", {
      name: /^(Guardar cambios|Guardando…)$/,
    });
    const door = await liveDoor(page);
    await db.query(
      "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [o.shopId, me],
    );
    await door.arrived();
    await save.click();
    if (pace === "slow") {
      await expect(save).toHaveText("Guardando…");
      await page.waitForTimeout(2_000);
      await expect(save).toHaveText("Guardando…");
      expect(door.mine).toEqual([]);
    }
    await door.release();
    await expect(page).toHaveURL(/\/sin-taller/, { timeout: 15_000 });
    expect(door.mine).toEqual(["/app/ajustes"]);
  });

  test(`a link followed while a live update is fetched opens (${pace})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const o = await owner(`enlace-${pace}`);
    await signIn(page, o.email);
    await page.goto("/app/ajustes/equipo");
    const door = await liveDoor(page);
    await nudge(db, o.id);
    await door.arrived();
    await page
      .getByRole("navigation", { name: "Secciones" })
      .getByRole("link", { name: "Clientes" })
      .click();
    // Slow, the page opens while the fetch still waits at the door: a link never waits for it.
    if (pace === "slow")
      await expect(
        page.getByRole("heading", { level: 1, name: "Clientes" }),
      ).toBeVisible({ timeout: 4_000 });
    await door.release();
    await expect(
      page.getByRole("heading", { level: 1, name: "Clientes" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/app\/clientes$/);
  });
}
