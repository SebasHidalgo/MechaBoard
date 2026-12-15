import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import {
  codes,
  createAccount,
  fillShop,
  freshMinute,
  latestCode,
  registerShop,
  revokeShopInvitation,
  shopInvitationLink,
  signUp,
} from "../support/auth";
import { brand } from "../../src/lib/brand";
import { choose } from "../support/select";
import { shots } from "../support/shots";
import { toast } from "../support/toasts";
import { expect, test } from "../support/test";

// Opening a shop from Administración's invitation (R4–R10, amendments 4 and 8), on a phone.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

// Each other browser in a context of its own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function newContext(browser: Browser) {
  const context = await browser.newContext();
  opened.push(context);
  return context;
}

const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

test("the link: the code to its address shown masked, Sus datos, Su taller, and the shop opens", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `marta+${stamp()}@mechaboard.test`;
  const link = await shopInvitationLink(email, "Taller Ñandú", "Marta Ñúñez");
  await page.goto(link);
  const main = page.getByRole("main");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: `Abra su taller en ${brand.name}`,
    }),
  ).toBeVisible();
  await expect(main).toContainText("m•••@mechaboard.test");
  await expect(main).not.toContainText(email);
  await shots(page, "registro-1-entrar");

  const seen = (await codes(email)).length;
  await freshMinute(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo/);
  await expect(main).toContainText("m•••@mechaboard.test");
  await expect(main).not.toContainText(email);
  await shots(page, "registro-2-codigo");
  await page.getByLabel("Código").fill(await latestCode(email, seen));

  await expect(
    page.getByRole("heading", { level: 1, name: "Sus datos" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('input[name="name"]')).toHaveValue("Marta Ñúñez");
  await shots(page, "registro-3-datos");
  await page.getByRole("button", { name: "Seguir" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: `Su taller en ${brand.name}` }),
  ).toBeVisible();
  await shots(page, "registro-4-taller");
  await fillShop(page, "Taller Ñandú");
  await expect(
    toast(page, "status", "«Taller Ñandú» quedó creado"),
  ).toBeVisible();
  const { rows } = await db.query(
    `SELECT m.role FROM memberships m JOIN auth.users u ON u.id = m.profile_id
     JOIN shops s ON s.id = m.shop_id WHERE u.email = $1 AND s.name = 'Taller Ñandú'`,
    [email],
  );
  expect(rows).toEqual([{ role: "owner" }]);

  // Used: the same link now says so, and leads into the shop.
  await page.goto(link);
  await expect(
    page.getByRole("heading", { level: 1, name: "Esta invitación ya se usó" }),
  ).toBeVisible();
  await shots(page, "registro-usada");
});

// Signing in at /entrar with no link: the address, then its code.
async function codeAtEntrar(page: Page, email: string) {
  const seen = (await codes(email)).length;
  // Locally Auth takes one code per address a second; the link's may have just left.
  if (seen) await page.waitForTimeout(1100);
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await freshMinute(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email, seen));
  await expect(page).not.toHaveURL(/\/entrar/, { timeout: 15_000 });
}

test("the link picks up where the person left off", async ({ page }) => {
  test.setTimeout(120_000);
  const email = `vuelve+${stamp()}@mechaboard.test`;
  const link = await shopInvitationLink(email, "Frenos La Ñ", "Ana Muñoz");
  const seen = (await codes(email)).length;
  await page.goto(link);
  await freshMinute(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email, seen));
  await expect(
    page.getByRole("heading", { level: 1, name: "Sus datos" }),
  ).toBeVisible({ timeout: 15_000 });

  // Away, then back by /entrar without the link: the invitation is found by the verified address (amendment 4).
  await page.context().clearCookies();
  await codeAtEntrar(page, email);
  await expect(page).toHaveURL(/\/sin-taller/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Tiene una invitación para abrir Frenos La Ñ",
    }),
  ).toBeVisible();
  await shots(page, "sin-taller-invitacion");
  await page.getByRole("link", { name: "Continuar" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sus datos" }),
  ).toBeVisible();
  await page.locator('input[name="name"]').fill("Ana Muñoz");
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `Su taller en ${brand.name}` }),
  ).toBeVisible();

  // The link again: straight to Su taller.
  await page.goto(link);
  await expect(
    page.getByRole("heading", { level: 1, name: `Su taller en ${brand.name}` }),
  ).toBeVisible();
  await fillShop(page, "Frenos La Ñ");
});

test("a team invitation sent to the address is taken from /sin-taller, without its link (amendment 4)", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const owner = await (await newContext(browser)).newPage();
  await registerShop(
    owner,
    `duena-equipo+${stamp()}@mechaboard.test`,
    "Dueña Equipo",
    "Taller Equipo Ñ",
  );
  const email = `mecanica+${stamp()}@mechaboard.test`;
  await owner.goto("/app/ajustes/equipo");
  await owner.getByRole("radio", { name: "Por correo" }).click();
  await owner.getByLabel("Correo de la persona").fill(email);
  await choose(owner, "Rol de la persona invitada", "Mecánico");
  await owner.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(
    toast(owner, "status", `Invitación enviada a ${email}.`),
  ).toBeVisible();

  // The account its link made earlier: plain /entrar makes none (docs/tenancy.md, "Sign-in codes").
  await createAccount(email);
  await codeAtEntrar(page, email);
  await expect(page).toHaveURL(/\/sin-taller/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Le invitaron a Taller Equipo Ñ",
    }),
  ).toBeVisible();
  await shots(page, "sin-taller-equipo");
  await page.getByLabel("Nombre y apellido").fill("Marta Ñandú");
  await page.getByRole("button", { name: "Aceptar y entrar" }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });
  const { rows } = await db.query(
    `SELECT m.role FROM memberships m JOIN auth.users u ON u.id = m.profile_id
     JOIN shops s ON s.id = m.shop_id WHERE u.email = $1 AND s.name = 'Taller Equipo Ñ'`,
    [email],
  );
  expect(rows).toEqual([{ role: "mechanic" }]);
});

test("another account signed in (R6): its own way on, or sign out back to the invitation, which waits", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const invited = `invitada+${stamp()}@mechaboard.test`;
  const other = `otra+${stamp()}@mechaboard.test`;
  const link = await shopInvitationLink(invited, "Taller Ñ Otro");
  await signUp(page, other, "Otra Persona");
  await page.goto(link);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Esta invitación es para otro correo",
    }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText("i•••@mechaboard.test");
  await shots(page, "registro-otra-cuenta");
  // At 360 px the button shortens the address, and the screen never widens.
  await page.setViewportSize({ width: 360, height: 780 });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);

  // Amendment 8: no shop, so R8's page; nothing changed on the invitation.
  await page.getByRole("link", { name: "Seguir con esta cuenta" }).click();
  await expect(page).toHaveURL(/\/sin-taller$/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: `${brand.name} funciona por invitación`,
    }),
  ).toBeVisible();

  await page.goto(link);
  await page.getByRole("button", { name: /^Entrar con i•••/ }).click();
  // Signed out, on the invitation itself: one tap sends the code to its address.
  await expect(page).toHaveURL(new RegExp(`${link}$`));
  const seen = (await codes(invited)).length;
  await freshMinute(invited);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(invited, seen));
  await expect(
    page.getByRole("heading", { level: 1, name: "Sus datos" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(link));
});

test("an expired or annulled link says so and how to get another (R7)", async ({
  page,
}) => {
  const expired = await shopInvitationLink(
    `vencida+${stamp()}@mechaboard.test`,
    "Taller Vencido",
    "Persona Ñ",
    { expired: true },
  );
  await page.goto(expired);
  await expect(
    page.getByRole("heading", { level: 1, name: "Esta invitación venció" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Escribirle por WhatsApp" }),
  ).toHaveAttribute("href", /^https:\/\/wa\.me\//);
  await shots(page, "registro-vencida");

  const revoked = await shopInvitationLink(
    `anulada+${stamp()}@mechaboard.test`,
  );
  await revokeShopInvitation(revoked);
  await page.goto(revoked);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Esta invitación ya no sirve",
    }),
  ).toBeVisible();
  await shots(page, "registro-anulada");

  await page.goto("/registro/no-existe");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "No encontramos esta invitación",
    }),
  ).toBeVisible();
});

test("an owner's second shop (R10): its own steps, and the way back to the first", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const email = `dos+${stamp()}@mechaboard.test`;
  await registerShop(page, email, "Pedro Ñamendi", "Taller Uno Ñ");
  await page.goto(await shopInvitationLink(email, "Taller Dos Ñ"));
  await expect(
    page.getByRole("heading", { level: 1, name: "Su otro taller" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "Queda aparte de Taller Uno Ñ",
  );
  await expect(
    page.getByRole("link", { name: "Volver a Taller Uno Ñ" }),
  ).toBeVisible();
  await shots(page, "registro-otro-taller");
  // A long name stays on the screen: the button shortens it, and the form never widens.
  await page
    .getByLabel("Nombre del taller")
    .fill("Frenos y Clutch Hermanos Quesada de La Unión de Tres Ríos");
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await fillShop(page, "Taller Dos Ñ");
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM memberships m JOIN auth.users u ON u.id = m.profile_id
     WHERE u.email = $1 AND m.role = 'owner'`,
    [email],
  );
  expect(rows).toEqual([{ n: 2 }]);
  await page.goto("/elegir-taller");
  await expect(
    page.getByRole("heading", { level: 1, name: "¿En cuál taller entra?" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Taller Uno Ñ");
  await expect(page.getByRole("main")).toContainText("Taller Dos Ñ");
  await shots(page, "registro-elegir");
});

test("without an invitation, /entrar leads to R8's page; /crear-taller too", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `nadie+${stamp()}@mechaboard.test`;
  await signUp(page, email, "Nadie Ñ");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: `${brand.name} funciona por invitación`,
    }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText("n•••@mechaboard.test");
  await shots(page, "sin-taller");
  await page.goto("/crear-taller");
  await expect(page).toHaveURL(/\/sin-taller$/);
});

test("removed from a shop (R9): the notice says how to come back", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const ownerEmail = `duena-r9+${stamp()}@mechaboard.test`;
  const owner = await (await newContext(browser)).newPage();
  await registerShop(owner, ownerEmail, "Dueña Ñ", "Taller Quita Ñ");
  const email = `quitado+${stamp()}@mechaboard.test`;
  await signUp(page, email, "Luis Quitado");
  // Added by hand, then removed by the owner through the database's own path (membership_events).
  await db.query(
    `INSERT INTO memberships (shop_id, profile_id, role, updated_at)
     SELECT m.shop_id, u.id, 'mechanic', now()
     FROM memberships m JOIN auth.users o ON o.id = m.profile_id, auth.users u
     WHERE o.email = $1 AND u.email = $2`,
    [ownerEmail, email],
  );
  await owner.goto("/app/ajustes/equipo");
  await owner
    .getByRole("button", { name: "Quitar a Luis Quitado del taller" })
    .click();
  await owner.getByRole("button", { name: "Sí, quitar" }).click();
  await expect(
    owner.getByText("Luis Quitado ya no está en el taller."),
  ).toBeVisible();

  await page.goto("/sin-taller");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Ya no forma parte de ese taller",
    }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "Para volver, pida que le inviten de nuevo.",
  );
  await shots(page, "sin-taller-quitado");
});
