import type { Page } from "@playwright/test";
import pg from "pg";
import { codes, freshMinute, latestCode, signUp } from "../support/auth";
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
  test.setTimeout(180_000);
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
