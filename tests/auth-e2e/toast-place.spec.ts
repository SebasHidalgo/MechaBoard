import type { Page } from "@playwright/test";
import pg from "pg";
import {
  codes,
  createAccount,
  freshMinute,
  latestCode,
  named,
  signIn,
  signUp,
} from "../support/auth";
import { shopWithOwner } from "../support/shops";
import { totp } from "../support/totp";
import { expect, test } from "../support/test";

// Toasts follow the page shown, never one the router keeps hidden (docs/design-system.md, "Messages": Place).

const place = (page: Page) =>
  page.getByRole("region", { name: "Avisos" }).evaluate((region) => {
    const bar = [...document.querySelectorAll(".top-bar")].find((b) =>
      b.checkVisibility(),
    );
    return {
      top: region.getBoundingClientRect().top,
      left: getComputedStyle(region).left,
      under: bar ? bar.getBoundingClientRect().bottom : 0,
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });

test("Back from Administración to its code page: toasts leave the hidden panel's places", async ({
  page,
  browser,
}) => {
  const admin = `admin-lugar+${Date.now()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  await db.query(
    "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
    [admin],
  );
  await db.end();
  await page.goto("/admin");
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
  const first = totp(secret);
  await page.getByLabel("Código").fill(first);
  await page.getByRole("heading", { name: "Su seguridad" }).waitFor();

  // Another browser, wide: the email code, then the app's code page, without a top bar.
  const other = await (
    await browser.newContext({
      ...test.info().project.use,
      viewport: { width: 1440, height: 900 },
    })
  ).newPage();
  const seen = (await codes(admin)).length;
  await other.goto("/entrar");
  await other.getByLabel("Correo").fill(admin);
  await freshMinute(admin);
  await other.getByRole("button", { name: "Enviarme un código" }).click();
  await other.getByLabel("Código").fill(await latestCode(admin, seen));
  const codePage = other.getByRole("heading", {
    level: 1,
    name: "Su código de seguridad",
  });
  await codePage.waitFor();
  const before = await place(other);
  expect(before.top).toBeCloseTo(0.5 * before.rem, 0);
  expect(before.left).not.toBe("0px");

  let code = totp(secret);
  while (code === first) {
    await other.waitForTimeout(2_000);
    code = totp(secret);
  }
  await other.getByLabel("Código").fill(code);
  await other
    .getByRole("heading", { level: 1, name: "Solicitudes piloto" })
    .waitFor();
  // The panel, with the code page hidden behind it: under its top bar, centred on the whole width.
  const panel = await place(other);
  expect(panel.top).toBeCloseTo(panel.under + 0.5 * panel.rem, 0);
  expect(panel.left, "the hidden sign-in frame's offset").toBe("0px");

  // Back: the panel is the hidden one now, and its top bar no longer counts.
  await other.goBack();
  await expect(other).toHaveURL(/\/admin\/verificar/);
  await expect(other.locator(".top-bar")).toBeHidden();
  const back = await place(other);
  expect(back.top, "the hidden panel's top bar").toBeCloseTo(0.5 * back.rem, 0);
  await other.context().close();
});

// An owner with a shop, signed in.
async function owner(page: Page, tag: string) {
  const email = `toast-${tag}+${Date.now()}@mechaboard.test`;
  await createAccount(email);
  await named(email, "Sofía Ñ");
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  await db.end();
  await shopWithOwner(rows[0].id, {
    name: "Taller Ñ Atrás",
    canton: "103",
    phone: "2222-3333",
  });
  await signIn(page, email);
}

// A phone docks toasts at the bottom (toast-dock.spec.ts); a tablet keeps them at the top.
test("on a tablet, a toast starts under the page's way back, never over it", async ({
  page,
}) => {
  await owner(page, "atras");
  await page.setViewportSize({ width: 800, height: 1000 });

  // A page with its way back: the toast lands under it, and the link still takes the tap.
  await page.goto("/app/clientes/nuevo?aviso=cliente-agregado");
  // The scripts' own toast, once it has taken the server's place; its region holds still while the card drops in.
  const region = page.locator("[data-toaster]");
  const card = region
    .getByRole("status")
    .filter({ hasText: "Cliente agregado." });
  const top = () => region.evaluate((r) => r.getBoundingClientRect().top);
  await expect(card).toBeVisible();
  const back = page.getByRole("main").getByRole("link", { name: "Clientes" });
  const link = (await back.boundingBox())!;
  expect(await top()).toBeGreaterThanOrEqual(link.y + link.height);
  await back.click({ trial: true });

  // Without one, it stays just under the top bar.
  await page.goto("/app/clientes?aviso=cliente-agregado");
  await expect(card).toBeVisible();
  const under = await page
    .locator(".top-bar")
    .evaluate((b) => b.getBoundingClientRect().bottom);
  expect(await top()).toBeCloseTo(under + 8, 0);
});

test("a toast keeps the page's gutter on a phone, and on a tablet never covers the page's title (F2-H3)", async ({
  page,
}) => {
  await owner(page, "titulo");
  const card = page
    .locator("[data-toaster]")
    .getByRole("status")
    .filter({ hasText: "Cliente agregado." });
  // Where the card rests, once its entrance is over.
  const rest = async () => {
    await expect(card).toBeVisible();
    let last = NaN;
    await expect
      .poll(
        async () => {
          const y = (await card.boundingBox())?.y ?? NaN;
          const still = y === last;
          last = y;
          return still;
        },
        { intervals: [250] },
      )
      .toBe(true);
    return (await card.boundingBox())!;
  };

  // A phone: the page's own gutter, 16 px, on both sides.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/app/clientes?aviso=cliente-agregado");
  const phone = await rest();
  expect(phone.x).toBeCloseTo(16, 0);
  expect(360 - phone.x - phone.width).toBeCloseTo(16, 0);

  // A tablet: the title's words stay in sight, with a way back above them or without.
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const path of [
    "/app/clientes/nuevo?aviso=cliente-agregado",
    "/app/clientes?aviso=cliente-agregado",
  ]) {
    await page.goto(path);
    const toast = await rest();
    const title = await page
      .getByRole("main")
      .getByRole("heading", { level: 1 })
      .evaluate((h) => {
        const range = document.createRange();
        range.selectNodeContents(h);
        const r = range.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
    const apart =
      toast.x >= title.x + title.width ||
      title.x >= toast.x + toast.width ||
      toast.y >= title.y + title.height ||
      title.y >= toast.y + toast.height;
    expect(apart, path).toBe(true);
    expect(768 - toast.x - toast.width, path).toBeGreaterThanOrEqual(24 - 1);
  }
});
