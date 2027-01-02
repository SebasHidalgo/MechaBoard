import type { Page } from "@playwright/test";
import pg from "pg";
import { choose } from "../support/select";
import {
  countToasts,
  neverAgain,
  onceFromAddress,
  toast,
} from "../support/toasts";
import {
  createAccount,
  named,
  registerShop,
  shopInvitationLink,
  signUp,
} from "../support/auth";
import { totp } from "../support/totp";
import { expect, test } from "../support/test";

// A toast belongs to the one answer that produced it: navigation, Back, Forward and a reload never bring it back.

const sections = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name, exact: true })
    .first()
    .click();

test.describe.serial("a shop's toasts show once", () => {
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage(test.info().project.use);
    await countToasts(page);
  });
  test.afterAll(() => page?.context().close());

  let link = "";
  const settings = () => sections(page, "Ajustes");
  const team = () => page.getByRole("link", { name: "Ver el equipo" }).click();

  test("the new shop's welcome", async () => {
    await registerShop(
      page,
      `aviso-una-vez+${Date.now()}@mechaboard.test`,
      "Begoña Núñez",
      "Taller Ñ Avisos",
    );
    await neverAgain(page, /quedó creado/, {
      away: settings,
      back: () => sections(page, "Pizarra"),
      here: /\/app$/,
    });
  });

  test("the shop's details, saved in Ajustes", async () => {
    await page.goto("/app/ajustes");
    await page.getByLabel(/Teléfono del taller/).fill("2551-1111");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await neverAgain(page, /Datos del taller guardados/, {
      away: team,
      back: settings,
      here: /\/app\/ajustes$/,
    });
  });

  test("a refusal carried in the address: it stays, and goes with its page (DANOS4)", async () => {
    await page.goto("/app/recibir?aviso=vehiculo-no-esta");
    const refusal = toast(
      page,
      "alert",
      "Ese vehículo ya no está en el taller.",
    );
    await expect(refusal).toBeVisible();
    await expect(page).toHaveURL(/\/app\/recibir$/);
    await expect(refusal).toBeVisible();
    await page.getByRole("link", { name: "Cancelar" }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(refusal).toHaveCount(0);
  });

  test("an invitation link, made in Equipo", async () => {
    await page.goto("/app/ajustes/equipo");
    await page.getByRole("radio", { name: "Por enlace" }).check();
    await choose(page, "Rol de la persona invitada", "Mecánico");
    await page.getByRole("button", { name: "Crear enlace" }).click();
    link = new URL(await page.getByLabel("Enlace de invitación").inputValue())
      .pathname;
    await neverAgain(page, /Enlace de invitación creado/, {
      away: settings,
      back: team,
      here: /\/app\/ajustes\/equipo$/,
    });
  });

  test("an invitation by email, sent from Equipo", async () => {
    await page.goto("/app/ajustes/equipo");
    await page
      .getByLabel("Correo de la persona")
      .fill(`invitada+${Date.now()}@mechaboard.test`);
    await choose(page, "Rol de la persona invitada", "Mecánico");
    await page.getByRole("button", { name: "Enviar invitación" }).click();
    await neverAgain(page, /Invitación enviada a/, {
      away: settings,
      back: team,
      here: /\/app\/ajustes\/equipo$/,
    });
  });

  test("a refusal: an invitation whose email did not go out", async () => {
    await page.goto("/app/ajustes/equipo");
    await page
      .getByLabel("Correo de la persona")
      .fill(`no-llega+${Date.now()}@mechaboard.test`);
    await choose(page, "Rol de la persona invitada", "Mecánico");
    await page.getByRole("button", { name: "Enviar invitación" }).click();
    await neverAgain(page, /el correo no salió/, {
      away: settings,
      back: team,
      here: /\/app\/ajustes\/equipo$/,
      kind: "alert",
    });
  });

  test("a refused acceptance, from the invitation page's ?error=", async ({
    browser,
  }) => {
    const other = await browser.newPage(test.info().project.use);
    await countToasts(other);
    await signUp(
      other,
      `acepta-aviso+${Date.now()}@mechaboard.test`,
      "Toño Ibáñez",
    );
    await onceFromAddress(
      other,
      `${link}?error=busy`,
      /ocupado con otro cambio/,
      {
        param: "error",
        kind: "alert",
      },
    );
    await other.context().close();
  });

  test("the profile, saved in Mi perfil", async () => {
    await page.goto("/app/perfil");
    await page.getByLabel(/^Teléfono/).fill("8888-2222");
    await page.getByRole("button", { name: "Guardar" }).click();
    await neverAgain(page, /Cambios guardados/, {
      away: settings,
      back: () => page.getByRole("link", { name: "Mi perfil" }).first().click(),
      here: /\/app\/perfil$/,
    });
  });
});

test.describe.serial("Administración's toasts show once", () => {
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage(test.info().project.use);
    await countToasts(page);
  });
  test.afterAll(async () => {
    try {
      await page?.context().close();
    } finally {
      await db.end();
    }
  });

  test("an authenticator app set up, from its ?aviso=", async () => {
    const admin = `admin-aviso+${Date.now()}@mechaboard.test`;
    await signUp(page, admin, "Guillermo Ñ");
    await db.query(
      "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
      [admin],
    );
    await page.goto("/admin");
    await page.getByRole("button", { name: "Configurar mi app" }).click();
    const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
    await page.getByLabel("Código").fill(totp(secret));
    await neverAgain(page, /su app autenticadora quedó configurada/, {
      away: () =>
        page.getByRole("link", { name: "Ir a Administración" }).click(),
      back: async () => {
        await page.getByLabel(/Su cuenta/).click();
        await page.getByRole("link", { name: "Seguridad" }).click();
      },
      here: /\/admin\/seguridad$/,
    });
  });

  test("an invitation sent, from its ?aviso=", async () => {
    await page.goto("/admin/invitar");
    await page.getByLabel("Nombre de la persona").fill("Ana Muñoz");
    await page
      .getByLabel("Nombre del taller")
      .fill(`Taller Aviso ${Date.now()}`);
    await page
      .getByLabel("Correo")
      .fill(`invitado-aviso+${Date.now()}@mechaboard.test`);
    await page.getByRole("button", { name: "Revisar y mandar" }).click();
    await page.getByRole("button", { name: "Mandarla" }).click();
    await neverAgain(page, /^Invitación mandada\.$/, {
      away: () => sections(page, "Talleres"),
      back: () => sections(page, "Invitaciones"),
      here: /\/admin\/invitaciones$/,
    });
  });
});

test.describe("an answer the address carried shows once", () => {
  test.beforeEach(({ page }) => countToasts(page));

  test("sign-in: a code that ran out, and Google", async ({ page }) => {
    await onceFromAddress(page, "/entrar?codigo=vencido", /Su código venció/, {
      param: "codigo",
      kind: "alert",
    });
    await onceFromAddress(
      page,
      "/entrar?error=google",
      /No pudimos entrar con Google/,
      { param: "error", kind: "alert" },
    );
  });

  test("a shop invitation's page: Google with another account", async ({
    page,
  }) => {
    const link = await shopInvitationLink(
      `abre-otro-google+${Date.now()}@mechaboard.test`,
      "Taller Ñ Google",
    );
    await onceFromAddress(
      page,
      `${link}?error=otro-correo`,
      /^La invitación es para otro correo: a•••@mechaboard\.test\. Entre con la cuenta de Google de ese correo o pida el código\.$/,
      { param: "error", kind: "alert" },
    );
    // The way back stays: the invitation's code and Google.
    await expect(
      page.getByRole("button", { name: "Continuar con Google" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /^Abra su taller en /,
    );
  });

  test("the code step: a code sent again, and one already used", async ({
    page,
  }) => {
    const email = `codigo-aviso+${Date.now()}@mechaboard.test`;
    await createAccount(email);
    await named(email, "Código Ñandú");
    await page.goto("/entrar");
    await page.getByLabel("Correo").fill(email);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await page.waitForURL(/\/entrar\/codigo$/);
    await onceFromAddress(
      page,
      "/entrar/codigo?reenviado=1",
      /le mandamos otro código/,
      { param: "reenviado" },
    );
    await onceFromAddress(
      page,
      "/entrar/codigo?codigo=usado",
      /Ese código ya se usó/,
      { param: "codigo", kind: "alert" },
    );
  });
});
