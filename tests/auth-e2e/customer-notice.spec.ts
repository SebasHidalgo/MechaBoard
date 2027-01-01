import { randomBytes } from "node:crypto";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, stepUrl } from "../support/damages";
import { fits } from "../support/fits";
import { linked, linkHash, unlock } from "../support/link-code";
import { ANSWERED } from "../support/received";
import { hears } from "../support/live";
import { expect, test } from "../support/test";
import { testIp } from "../support/unique";

// The shop's privacy notice to its customers (docs/f2.md, R14, F2-K): from the link before its code, from step 8, from Ajustes, and «Sin aviso» on the customer's page.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const scripts = "**/_next/static/chunks/**/*.js";
const shopOf = async (id: string) =>
  (
    await db.query<{ name: string; phone: string }>(
      "SELECT s.name, s.phone FROM shops s JOIN receptions r ON r.shop_id = s.id WHERE r.id = $1",
      [id],
    )
  ).rows[0];

test("the link's page opens it before any code, without scripts, saying nothing of the customer", async ({
  page,
}) => {
  const t = await arrange.team("avisoenlace");
  const { id, path } = await linked(arrange, t);
  const shop = await shopOf(id);
  await page.route(scripts, (r) => r.abort());
  await page.goto(path);
  await page.getByRole("link", { name: "Aviso de privacidad" }).click();
  await expect(page).toHaveURL(new RegExp(`${path}/aviso$`));
  await expect(
    page.getByRole("heading", { level: 1, name: "Aviso de privacidad" }),
  ).toBeVisible();
  const main = page.locator("main");
  await expect(main).toContainText(shop.name);
  await expect(main).toContainText(shop.phone);
  await expect(main).toContainText("Estados Unidos");
  expect(await page.content()).not.toMatch(/Dora|dora\.|•••/);
  await page.getByRole("link", { name: "Volver" }).click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
});

test("a link that opens nothing opens no notice, and each one counts: past 30 in an hour, the right one waits too", async ({
  page,
}) => {
  const t = await arrange.team("avisolimite");
  const { path } = await linked(arrange, t);
  await page.goto(`/r/${"x".repeat(43)}/aviso`);
  await expect(
    page.getByRole("heading", { name: "Este enlace no está disponible" }),
  ).toBeVisible();
  // A connection of its own: the limit counts by it.
  const headers = { "x-forwarded-for": testIp() };
  for (let i = 0; i < 30; i++) {
    const r = await page.request.get(
      `/r/${randomBytes(32).toString("base64url")}/aviso`,
      { headers },
    );
    expect(await r.text()).toContain("Este enlace no está disponible");
  }
  const right = await page.request.get(`${path}/aviso`, { headers });
  expect(await right.text()).toContain("Demasiados intentos");
});

test("reception shows it at the counter: from step 8 in another tab, and from Ajustes", async ({
  page,
}) => {
  const t = await arrange.team("avisotaller");
  const d = await arrange.draft(t);
  await arrange.written(
    t.reception,
    `UPDATE receptions SET ${ANSWERED}, damages = '[]', step = 7 WHERE id = $1 RETURNING id`,
    [d.id],
  );
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 8));
  const [tab] = await Promise.all([
    page.context().waitForEvent("page"),
    page.getByRole("link", { name: /Ver el aviso de privacidad/ }).click(),
  ]);
  await expect(
    tab.getByRole("heading", { level: 1, name: "Aviso de privacidad" }),
  ).toBeVisible();
  await expect(tab.locator("main")).toContainText("Estados Unidos");
  await tab.close();
  await page.goto("/app/ajustes");
  await page.getByRole("link", { name: "Ver el aviso" }).click();
  await expect(page).toHaveURL(/\/app\/ajustes\/aviso$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Aviso de privacidad" }),
  ).toBeVisible();
});

test("the customer's page says «Sin aviso» until a reception is accepted, and then which, live", async ({
  page,
}) => {
  const t = await arrange.team("avisosin");
  const { id } = await linked(arrange, t);
  const { rows } = await db.query<{ customer_id: string }>(
    "SELECT customer_id FROM receptions WHERE id = $1",
    [id],
  );
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${rows[0].customer_id}`);
  await expect(page.getByText("Sin aviso todavía")).toBeVisible();
  await hears(page, ":customers");
  // As the link's «Acepto» writes it (app.reception_accept).
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.accepting', 'on', true)");
    await c.query(
      "UPDATE receptions SET accepted_by = 'Dora Ñ', notice_version = '1.1' WHERE id = $1",
      [id],
    );
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await expect(
    page.getByText(/^Con la recepción R-0001, aceptada el/),
  ).toBeVisible();
  await expect(page.getByText("Sin aviso todavía")).toHaveCount(0);
});

test("fits at every width, a long shop's name too, its targets 44 px or more", async ({
  page,
}) => {
  const t = await arrange.team("avisoancho");
  const { path, email } = await linked(arrange, t);
  await db.query("UPDATE shops SET name = $2 WHERE id = $1", [
    t.shopId,
    `Transmisiones${"y".repeat(40)}`,
  ]);
  // The link's own pages, whose foot opens the notice: with no email, before the code, the reception, locked.
  const link = async (what: string) => {
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        page.getByRole("link", { name: "Aviso de privacidad", exact: true }),
      ).toBeVisible();
      expect(await fits(page), `${what} at ${width}`).toBe(true);
    }
  };
  const address = (to: string | null) =>
    db.query(
      "UPDATE customers SET email = $2 WHERE shop_id = $1 AND email IS NOT DISTINCT FROM $3",
      [t.shopId, to, to === null ? email : null],
    );
  await address(null);
  await page.goto(path);
  await expect(page.getByText("El taller necesita su correo")).toBeVisible();
  await link("no email");
  await address(email);
  await page.goto(path);
  await link("before the code");
  await unlock(page, path, email);
  await link("the reception");
  await db.query(
    "UPDATE reception_links SET wrong_codes = 10 WHERE token_hash = $1",
    [linkHash(path)],
  );
  await page.context().clearCookies();
  await page.goto(path);
  await expect(
    page.getByText("Pídale al taller un enlace nuevo"),
  ).toBeVisible();
  await link("locked");
  await signIn(page, t.mechanic.email);
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [at, back] of [
      [`${path}/aviso`, "Volver"],
      ["/app/ajustes/aviso", "Ajustes"],
    ]) {
      await page.goto(at);
      const link = page
        .locator("main")
        .getByRole("link", { name: back, exact: true })
        .first();
      await expect(link).toBeVisible();
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await fits(page), `${at} at ${width}`).toBe(true);
      // Nothing of the text past its panel's edge.
      expect(
        await page
          .getByRole("region", { name: "Quién es responsable de sus datos" })
          .evaluate((part) => {
            const edge = part.parentElement!.getBoundingClientRect().right;
            return [...part.querySelectorAll("*")].every(
              (el) => el.getBoundingClientRect().right <= edge,
            );
          }),
        `the text of ${at} at ${width}`,
      ).toBe(true);
    }
  }
});
