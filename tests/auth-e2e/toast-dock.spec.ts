import type { Browser, Locator } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import {
  arranged,
  next,
  running,
  stepUrl,
  zoneButton,
} from "../support/damages";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// On a phone a toast docks over the bottom bars and never covers a button (docs/design-system.md, "Messages": Place; M6).

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

async function person(tag: string, name: string) {
  const email = `dock-${tag}+${Date.now()}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id };
}

// Settled: the docked card has dropped in, so its box is where it stays; the server's card goes as the scripts run.
async function landed(card: Locator) {
  const docked = card.and(card.page().locator("[data-toaster] *"));
  await expect(docked).toBeVisible();
  await docked.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  return (await docked.boundingBox())!;
}

// None of `targets` is under the toast.
async function clear(card: Box, targets: Locator, what: string) {
  const boxes = await targets.evaluateAll((els) =>
    els
      .filter((e) => e.checkVisibility())
      .map((e) => {
        const r = e.getBoundingClientRect();
        return {
          label: e.textContent?.trim() || e.getAttribute("aria-label"),
          box: { x: r.x, y: r.y, width: r.width, height: r.height },
        };
      }),
  );
  expect(boxes.length, what).toBeGreaterThan(0);
  for (const b of boxes)
    expect(overlaps(card, b.box), `toast over ${what}: ${b.label}`).toBe(false);
}

async function phone(
  browser: Browser,
  size: { width: number; height: number },
) {
  const use = { ...test.info().project.use, viewport: size };
  return (await browser.newContext(use)).newPage();
}

for (const size of [
  { width: 360, height: 640 },
  { width: 375, height: 667 },
]) {
  test(`toasts at ${size.width}×${size.height}: over the tab bar, the step's bar and a sheet, never on a button`, async ({
    browser,
  }) => {
    const owner = await person(`d${size.width}`, "Dueña Dock");
    const mech = await person(`m${size.width}`, "Mecánico Dock");
    const { id: shopId } = await shopWithOwner(owner.id, {
      name: "Taller Ñ Dock",
      canton: "103",
      phone: "2222-3333",
    });
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      [shopId, mech.id],
    );
    const page = await phone(browser, size);
    await signIn(page, owner.email);

    // M6: at the top it covered the page's own buttons («Cliente nuevo», «Buscar»).
    await page.goto("/app/clientes?aviso=cliente-agregado");
    await clear(
      await landed(toast(page, "status", "Cliente agregado.")),
      page.getByRole("main").locator("button, a[href], [role=radio]"),
      "the page",
    );

    // The tab bar: the toast stands on it, clear of the way back and the header.
    await page.goto("/app/clientes/nuevo?aviso=cliente-agregado");
    const added = toast(page, "status", "Cliente agregado.");
    const card = await landed(added);
    const bar = (await page
      .getByRole("navigation", { name: "Secciones" })
      .boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(bar.y);
    await clear(
      card,
      page.getByRole("navigation", { name: "Secciones" }).getByRole("link"),
      "the tab bar",
    );
    await clear(card, page.locator("[data-back-link]"), "the way back");
    await clear(
      card,
      page.locator("header").locator("button, a[href], [role=radio]"),
      "the top bar",
    );
    // The page's end scrolls clear of it.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = page.getByRole("main").getByRole("button").last();
    expect(overlaps(await landed(added), (await last.boundingBox())!)).toBe(
      false,
    );

    // A step's action bar: an answer to «Seguir» stands on the bar, never on the button.
    const { rows } = await db.query<{ id: string }>(
      `WITH c AS (
         INSERT INTO customers (shop_id, kind, name, phone)
         VALUES ($1, 'person', 'Cliente Dock', '+50688887777') RETURNING id
       ), v AS (
         INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
         SELECT $1, c.id, $2, 'suv', 'toyota', 'toyota-rush', 2020, 'red' FROM c RETURNING id, customer_id
       )
       INSERT INTO receptions (shop_id, vehicle_id, customer_id, step)
       SELECT $1, v.id, v.customer_id, 2 FROM v RETURNING id`,
      [shopId, `DCK${size.width}`],
    );
    await page.goto(`/app/recibir?recepcion=${rows[0].id}&paso=3`);
    await page
      .getByRole("textbox", { name: "Lo que dice el cliente" })
      .fill("Ruido al frenar.");
    await page.context().setOffline(true);
    const seguir = page.getByRole("button", { name: "Seguir", exact: true });
    await seguir.click();
    const offline = toast(page, "alert", /No hay conexión/);
    const onStep = await landed(offline);
    const actions = (await page.locator("[data-action-bar]").boundingBox())!;
    expect(onStep.y + onStep.height).toBeLessThanOrEqual(actions.y);
    await clear(
      onStep,
      page.locator("[data-action-bar]").getByRole("button"),
      "the action bar",
    );
    await page.context().setOffline(false);
    await offline.getByRole("button", { name: "Cerrar aviso" }).click();

    // A sheet: a refusal over it stands above its buttons.
    await page.goto("/app/ajustes/equipo");
    const row = page
      .getByRole("list", { name: "Personas" })
      .getByRole("listitem")
      .filter({ hasText: "Mecánico Dock" });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /^Quitar/ }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await page.context().setOffline(true);
    await sheet.getByRole("button", { name: "Sí, quitar" }).click();
    const refused = await landed(toast(page, "alert", /No hay conexión/));
    await clear(refused, sheet.getByRole("button"), "the sheet");
    await page.context().setOffline(false);
    await sheet.getByRole("button", { name: "Cancelar" }).click();
    await expect(sheet).toBeHidden();

    // A sheet as tall as the screen (two long reports to compare): a refusal over it covers none of its buttons, its top's included (F2-F4).
    const long = (word: string) => `${word} `.repeat(150).trim();
    await page.goto(`/app/recibir?recepcion=${rows[0].id}&paso=3`);
    await expect(
      page.getByRole("button", { name: "Revisión general" }),
    ).toBeEnabled();
    await page
      .getByRole("textbox", { name: "Lo que dice el cliente" })
      .fill(long("Mío"));
    await db.query("UPDATE receptions SET reported = $2 WHERE id = $1", [
      rows[0].id,
      long("Suyo"),
    ]);
    await page.getByRole("button", { name: "Seguir", exact: true }).click();
    const tall = page.getByRole("dialog");
    await expect(tall).toContainText(
      "guardó este paso mientras usted escribía",
    );
    await tall.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    );
    expect((await tall.boundingBox())!.y).toBeLessThan(size.height / 8);
    await page.context().setOffline(true);
    await tall.getByRole("button", { name: "Guardar lo mío" }).click();
    // Low on the sheet, by the thumb: never at its top, under the header.
    const over = await landed(toast(page, "alert", /No hay conexión/));
    expect(over.y).toBeGreaterThan(size.height / 2);
    await clear(over, tall.getByRole("button"), "the tall sheet");
    // Read from its top again, its close button in view: still clear of every button.
    await tall.evaluate((el) => el.scrollTo(0, 0));
    await page.waitForTimeout(600);
    const after = await landed(toast(page, "alert", /No hay conexión/));
    expect(after.y).toBeGreaterThan(size.height / 2);
    await clear(after, tall.getByRole("button"), "the tall sheet's top");
    await page.context().setOffline(false);
    await page.context().close();
  });
}

test("a toast has its words' room from its first frame: with the page scrolled as it appears, it stands on no part of the drawing (F2-L)", async ({
  browser,
}) => {
  const { team, draft } = arranged(db);
  const t = await team("sitio");
  const d = await draft(t);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // The page scrolls with the card's own arrival; each frame while the toast holds still says its height, and whether it covers the hood.
  const frames = zoneButton(page, "hood").evaluate(
    (hood) =>
      new Promise<{ height: number; covered: boolean }[]>((done) => {
        const seen: { height: number; covered: boolean }[] = [];
        const look = (card: Element) => {
          const at = hood.getBoundingClientRect();
          const top = document.elementFromPoint(at.x, at.y);
          seen.push({
            height: (card as HTMLElement).offsetHeight,
            covered: card.contains(top),
          });
          if (seen.length < 12) requestAnimationFrame(() => look(card));
          else done(seen);
        };
        new MutationObserver((_, watch) => {
          const card = document.querySelector("[data-toaster] [role=alert]");
          if (!card) return;
          watch.disconnect();
          hood.scrollIntoView({ block: "center" });
          requestAnimationFrame(() => look(card));
        }).observe(document.body, { childList: true, subtree: true });
      }),
  );
  await next(page);
  const seen = await frames;
  expect(seen.filter((f) => f.covered)).toEqual([]);
  expect(new Set(seen.map((f) => f.height)).size, "its height").toBe(1);
  await expect(toast(page, "alert", "Marque al menos un daño")).toHaveText(
    "Marque al menos un daño, o marque «Sin daños visibles».",
  );
});
