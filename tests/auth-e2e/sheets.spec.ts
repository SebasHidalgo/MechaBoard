import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Locator,
  Page,
} from "@playwright/test";
import { choose } from "../support/select";
import { toast } from "../support/toasts";
import pg from "pg";
import { registerShop, signUp } from "../support/auth";
import { expect, test } from "../support/test";

// 375×667 is the smallest iPhone still in use.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

// Each other browser in a context of its own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function newContext(browser: Browser, options?: BrowserContextOptions) {
  const context = await browser.newContext(options);
  opened.push(context);
  return context;
}

const userId = async (email: string) =>
  (await db.query("SELECT id FROM auth.users WHERE email = $1", [email]))
    .rows[0].id as string;

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

// Opens a sheet, checks it, and closes it with `close` (Cancelar, or Entendido when blocked).
async function checkSheet(
  page: Page,
  open: () => Promise<unknown>,
  close: string,
) {
  await open();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  // Settled: its enter animation has finished.
  await sheet.evaluate((el) =>
    Promise.all(el.getAnimations().map((a) => a.finished)),
  );
  const facts = await sheet.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const buttons = [...el.querySelectorAll("button")].map((b) => {
      const box = b.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return { label: b.textContent?.trim(), reached: b.contains(hit) };
    });
    return {
      top: r.top,
      bottom: r.bottom,
      height: window.innerHeight,
      buttons,
      mainInert: !!document.querySelector("main")?.closest("[inert]"),
      barInert: !!document
        .querySelector("nav.fixed, nav[class*='fixed']")
        ?.closest("[inert]"),
    };
  });
  expect(facts.top).toBeGreaterThanOrEqual(0);
  expect(facts.bottom).toBeLessThanOrEqual(facts.height + 0.5);
  expect(facts.buttons.length).toBeGreaterThan(0);
  for (const b of facts.buttons)
    expect(b, b.label).toMatchObject({ reached: true });
  expect(facts.mainInert).toBe(true);
  expect(facts.barInert).toBe(true);
  await sheet.getByRole("button", { name: close }).click();
  await expect(sheet).toBeHidden();
  // Nothing stays inert once it closes.
  expect(await page.locator("[inert]").count()).toBe(0);
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
]) {
  test(`every sheet at ${viewport.width}×${viewport.height}, then a mechanic leaves`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const stamp = `${Date.now()}-${viewport.width}`;
    const use = { ...test.info().project.use, viewport };
    const owner = await (await newContext(browser, use)).newPage();
    const mech = await (await newContext(browser, use)).newPage();
    const ownerEmail = `hojas+${stamp}@mechaboard.test`;
    const mechEmail = `hojas-m+${stamp}@mechaboard.test`;

    await registerShop(owner, ownerEmail, "Dueña Hojas", "Taller Ñ Hojas");
    await expect(owner).toHaveURL(/\/app$/);
    const shopId = (
      await db.query(
        "SELECT shop_id FROM memberships WHERE profile_id = $1 AND role = 'owner'",
        [await userId(ownerEmail)],
      )
    ).rows[0].shop_id as string;
    await signUp(mech, mechEmail, "Mecánico Hojas");
    await expect(mech).toHaveURL(/\/sin-taller$/);
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      [shopId, await userId(mechEmail)],
    );

    // The team page: a pending email invitation gives "Reenviar" and "Revocar".
    await owner.goto("/app/ajustes/equipo");
    await owner.getByRole("radio", { name: "Por correo" }).click();
    await owner
      .getByLabel("Correo de la persona")
      .fill(`h+${stamp}@mechaboard.test`);
    await choose(owner, "Rol de la persona invitada", "Mecánico");
    const send = owner.getByRole("button", { name: "Enviar invitación" });
    await send.click();
    // The answer never covers the button it came from, so the next invitation goes out at once.
    const sent = toast(
      owner,
      "status",
      `Invitación enviada a h+${stamp}@mechaboard.test.`,
    );
    await expect(sent).toBeVisible();
    await sent.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
    );
    const [toastBox, buttonBox] = [
      await sent.boundingBox(),
      await send.boundingBox(),
    ];
    expect(
      overlaps(toastBox!, buttonBox!),
      `toast ${JSON.stringify(toastBox)} over Enviar invitación ${JSON.stringify(buttonBox)}`,
    ).toBe(false);
    await owner.screenshot({
      path: test.info().outputPath(`toast-${viewport.width}.png`),
    });
    const pending = owner.getByRole("region", {
      name: "Invitaciones pendientes",
    });
    // An email that does not go out: the invitation stays, says so, and offers "Reintentar".
    await owner
      .getByLabel("Correo de la persona")
      .fill(`no-llega+${stamp}@mechaboard.test`);
    await owner.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(
      owner.getByText(
        "La invitación quedó creada, pero el correo no salió. Puede reintentar desde la lista.",
      ),
    ).toBeVisible();
    const failed = pending
      .getByRole("listitem")
      .filter({ hasText: "no-llega" });
    await expect(failed).toContainText("No se pudo enviar");
    // Retrying fails again: the answer says what to do now, not where to go to retry.
    await failed.getByRole("button", { name: "Reintentar" }).click();
    await owner
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, reintentar" })
      .click();
    await expect(
      toast(
        owner,
        "alert",
        "El correo no salió. Intente de nuevo, o mejor comparta un enlace por WhatsApp.",
      ),
    ).toBeVisible();
    await owner
      .getByRole("dialog")
      .getByRole("button", { name: "Cancelar" })
      .click();
    await expect(
      failed.getByRole("button", { name: "Reintentar" }),
    ).toBeVisible();
    await expect(
      pending.getByRole("button", { name: "Reenviar" }),
    ).toBeVisible();
    // Both answers stay until closed, and never cover a row's buttons (M6): each takes the tap meant for it.
    await expect(
      owner.getByRole("region", { name: "Avisos" }).getByRole("alert"),
    ).toHaveCount(2);
    for (const b of [
      failed.getByRole("button", { name: "Reintentar" }),
      pending.getByRole("button", { name: "Reenviar" }),
    ])
      await expect
        .poll(
          () =>
            b.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const x = r.left + r.width / 2;
              const y = r.top + r.height / 2;
              return (
                y < 0 ||
                y > innerHeight ||
                el.contains(document.elementFromPoint(x, y))
              );
            }),
          { message: "a toast over a row's button", timeout: 3000 },
        )
        .toBe(true);
    const row: Locator = owner
      .getByRole("list", { name: "Personas" })
      .getByRole("listitem")
      .filter({ hasText: "Mecánico Hojas" });

    await checkSheet(
      owner,
      () => choose(row, "Rol de Mecánico Hojas", "Recepción"),
      "Cancelar",
    );
    await checkSheet(
      owner,
      () => row.getByRole("button", { name: /^Quitar/ }).click(),
      "Cancelar",
    );
    await checkSheet(
      owner,
      () => pending.getByRole("button", { name: "Reenviar" }).click(),
      "Cancelar",
    );
    await checkSheet(
      owner,
      () => pending.getByRole("button", { name: "Revocar" }).first().click(),
      "Cancelar",
    );

    // Ajustes: hand-over, and leaving, which the sole owner cannot do.
    await owner.goto("/app/ajustes");
    await choose(owner, "Quién recibe el taller", "Mecánico Hojas");
    await choose(owner, "Usted queda como", /^Administrador/);
    await checkSheet(
      owner,
      () => owner.getByRole("button", { name: "Traspasar el taller" }).click(),
      "Cancelar",
    );
    await checkSheet(
      owner,
      () => owner.getByRole("button", { name: "Salir del taller" }).click(),
      "Entendido",
    );

    // The mechanic leaves from Ajustes, through the sheet, and the next page says so.
    await mech.goto("/app/ajustes");
    await checkSheet(
      mech,
      () => mech.getByRole("button", { name: "Salir del taller" }).click(),
      "Cancelar",
    );
    await mech.getByRole("button", { name: "Salir del taller" }).click();
    await mech
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, salir" })
      .click();
    await expect(mech).toHaveURL(/\/sin-taller/);
    await expect(toast(mech, "status", "Salió del taller.")).toBeVisible();
  });
}
