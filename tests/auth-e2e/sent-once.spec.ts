import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { toast } from "../support/toasts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { pathOf } from "../support/app-url";
import { choose } from "../support/select";
import {
  ageCode,
  codes,
  createAccount,
  latestCode,
  named,
  registerShop,
  shopInvitationLink,
  signUp,
} from "../support/auth";
import { withoutLive } from "../support/live";
import { expect, test } from "../support/test";

// Nothing is created or sent twice, not even by a double tap the screen cannot stop.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const scripts = "**/_next/static/chunks/**/*.js";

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

const count = async (sql: string, value: string) =>
  Number((await db.query(sql, [value])).rows[0].n);
const ownedShops = (email: string) =>
  count(
    `SELECT count(*) AS n FROM memberships m JOIN profiles p ON p.id = m.profile_id
     WHERE p.email = $1 AND m.role = 'owner'`,
    email,
  );
const invitationsTo = (email: string) =>
  count(`SELECT count(*) AS n FROM invitations WHERE email = $1`, email);
const linkInvitations = (shopName: string) =>
  count(
    `SELECT count(*) AS n FROM invitations i JOIN shops s ON s.id = i.shop_id
     WHERE s.name = $1 AND i.email IS NULL`,
    shopName,
  );
const emailsTo = (to: string) =>
  readFileSync(process.env.PILOT_FAKE_LOG!, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { event: string; to?: string })
    .filter((l) => l.event === "invitation_emailed" && l.to === to).length;

// Every action POST that got its answer, from this page on.
function answers(page: Page) {
  let n = 0;
  page.on("response", (r) => {
    if (r.request().method() === "POST" && r.request().headers()["next-action"])
      n++;
  });
  return () => n;
}
const doubleTap = (form: Locator) =>
  form.evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });

// The first POST's answer is late, so the person taps again; WebKit sends it, Chromium drops it.
async function slowSecondTap(
  page: Page,
  button: string,
  { lost = false }: { lost?: boolean } = {},
) {
  let posted = 0;
  await page.route(
    (url) => !url.pathname.startsWith("/_next/"),
    async (route) => {
      if (route.request().method() !== "POST" || posted++)
        return route.continue();
      // Lost: the server answers, but none of it, cookies included, reaches the browser.
      if (lost) {
        const r = route.request();
        const headers = await r.allHeaders();
        delete headers.host;
        delete headers["content-length"];
        // WebKit's request lists no cookies: the browser's own, as it would send them.
        const cookie = (await page.context().cookies(r.url()))
          .map((c) => `${c.name}=${c.value}`)
          .join("; ");
        await fetch(r.url(), {
          method: "POST",
          headers: { ...headers, cookie },
          body: new Uint8Array(r.postDataBuffer() ?? []),
          redirect: "manual",
        });
        await new Promise((done) => setTimeout(done, 3000));
        return route.abort().catch(() => {});
      }
      const answer = await route.fetch({ maxRedirects: 0 });
      await new Promise((r) => setTimeout(r, 3000));
      await route.fulfill({ response: answer }).catch(() => {});
    },
  );
  // Through the page itself: Playwright's locators would wait for the first page to land.
  const tap = () =>
    page
      .evaluate(
        (text) =>
          [...document.querySelectorAll("button")]
            .find((b) => b.textContent?.trim() === text)!
            .click(),
        button,
      )
      .catch(() => {});
  await tap();
  await expect.poll(() => posted).toBe(1);
  await page.waitForTimeout(500);
  await tap();
  return () => posted;
}

// Su taller's fields only: the test taps «Abrir» itself.
async function typeShop(page: Page, name: string) {
  await page.getByLabel("Nombre del taller").fill(name);
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  // Its cantons come with the page again (F2-H).
  await page.getByRole("button", { name: "Ver cantones" }).click();
  await expect(page).toHaveURL(/[?&]recarga=[\w-]{22}/);
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
}

const ownerWithShop = (page: Page, email: string, shop: string) =>
  registerShop(page, email, "Dueña Una Vez", shop);

test("before the scripts, a second tap while the first is slow creates one shop", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "webkit", "Chromium never sends the second tap");
  const email = `uno-taller+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Dueña Una Vez");
  await page.goto(await shopInvitationLink(email, "Taller Ñ Una Vez"));
  await page.route(scripts, (r) => r.abort());
  await page.reload();
  await typeShop(page, "Taller Ñ Una Vez");
  const posted = await slowSecondTap(page, "Abrir Taller Ñ Una Vez");
  await expect(page).toHaveURL(/\/app\?creado=[\w-]+$/);
  expect(posted()).toBe(2);
  expect(await ownedShops(email)).toBe(1);
  await page.reload();
  expect(await ownedShops(email)).toBe(1);
});

test("before the scripts, an invitation lands on a plain page: a reload sends nothing again", async ({
  page,
}) => {
  const stamp = Date.now();
  await ownerWithShop(
    page,
    `invita-sin+${stamp}@mechaboard.test`,
    "Taller Ñ Sin",
  );
  await page.route(scripts, (r) => r.abort());
  await page.goto("/app/ajustes/equipo");
  const invitee = `sin-guion+${stamp}@mechaboard.test`;
  await page.getByLabel("Correo de la persona").fill(invitee);
  await page.getByLabel("Rol de la persona invitada").selectOption("mechanic");
  const posted = page.waitForResponse((r) => r.request().method() === "POST");
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  expect((await posted).status()).toBe(303);
  // The answer travels as a code in the address (src/lib/flash.ts), shown as the same toast.
  await expect(page).toHaveURL(
    /\/app\/ajustes\/equipo\?aviso=invitacion-enviada$/,
  );
  await expect(toast(page, "status", "Invitación enviada.")).toBeVisible();
  await expect(page.getByText(invitee)).toBeVisible();
  const reloaded = page.waitForRequest((r) => r.isNavigationRequest());
  await page.reload();
  expect((await reloaded).method()).toBe("GET");
  expect(await invitationsTo(invitee)).toBe(1);
  expect(emailsTo(invitee)).toBe(1);
});

test("a double tap on 'Crear enlace' creates one invitation, and its link works", async ({
  page,
  browser,
}) => {
  const stamp = Date.now();
  const shop = `Taller Ñ Enlace ${stamp}`;
  await ownerWithShop(page, `enlace-uno+${stamp}@mechaboard.test`, shop);
  // A live update is an action posted to the page too (docs/realtime.md): kept out, so only the taps are counted.
  await withoutLive(page);
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
  const answered = answers(page);
  await doubleTap(
    page.locator("form", {
      has: page.getByRole("button", { name: "Crear enlace" }),
    }),
  );
  await expect.poll(answered, { timeout: 15_000 }).toBe(2);
  const link = await page.getByLabel("Enlace de invitación").inputValue();
  expect(await linkInvitations(shop)).toBe(1);
  const token = new URL(link).pathname.split("/").pop()!;
  const hash = createHash("sha256").update(token).digest("hex");
  expect(
    await count(
      `SELECT count(*) AS n FROM invitations WHERE token_hash = $1`,
      hash,
    ),
  ).toBe(1);

  // The link shown is the one that works.
  const guest = await (await newContext(browser)).newPage();
  await signUp(
    guest,
    `acepta-uno+${stamp}@mechaboard.test`,
    "Invitado Una Vez",
    pathOf(link),
  );
  await guest.getByRole("button", { name: "Aceptar" }).click();
  await expect(guest).toHaveURL(/\/app$/);
});

test("before the scripts, a second tap on 'Aceptar' while the first is slow lands in the shop", async ({
  page,
  browser,
  browserName,
}) => {
  test.skip(browserName !== "webkit", "Chromium never sends the second tap");
  const stamp = Date.now();
  const shop = `Taller Ñ Acepta ${stamp}`;
  await ownerWithShop(page, `acepta-duena+${stamp}@mechaboard.test`, shop);
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
  await page.getByRole("button", { name: "Crear enlace" }).click();
  const link = await page.getByLabel("Enlace de invitación").inputValue();

  const guest = await (await newContext(browser)).newPage();
  const email = `acepta-lento+${stamp}@mechaboard.test`;
  await signUp(guest, email, "Invitada Lenta", pathOf(link));
  await expect(guest.getByRole("button", { name: "Aceptar" })).toBeVisible();
  await guest.route(scripts, (r) => r.abort());
  await guest.reload();
  const posted = await slowSecondTap(guest, "Aceptar y entrar");
  await expect(guest).toHaveURL(/\/app$/);
  expect(posted()).toBe(2);
  expect(
    await count(
      `SELECT count(*) AS n FROM memberships m JOIN profiles p ON p.id = m.profile_id
       WHERE p.email = $1`,
      email,
    ),
  ).toBe(1);
});

test("with the scripts, each 'Otro código' is a new send: the form takes a new token", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const email = `otro-dos+${Date.now()}@mechaboard.test`;
  await createAccount(email);
  await named(email, "Otro Dos Ñandú");
  await page.clock.install();
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  // The email step stays in the page, hidden for back and forward: the code form's own token.
  const token = () =>
    page
      .locator("form", {
        has: page.getByRole("button", { name: /Otro código/ }),
      })
      .locator('input[name="formToken"]')
      .inputValue();
  const first = await token();
  // The button's minute passes on the page's clock and in the cookie; Auth here takes one code a second.
  await page.clock.fastForward(61_000);
  await ageCode(context);
  await page.waitForTimeout(1100);
  await page.getByRole("button", { name: /Otro código/ }).click();
  await expect.poll(async () => (await codes(email)).length).toBe(2);
  await expect.poll(token).not.toBe(first);
  // Its next minute, skipped: the second send goes out with the new token.
  await page.waitForTimeout(1100);
  await ageCode(context);
  await page
    .getByRole("button", { name: /Otro código/ })
    .evaluate((b: HTMLButtonElement) => {
      b.disabled = false;
      b.form!.requestSubmit(b);
    });
  await expect.poll(async () => (await codes(email)).length).toBe(3);
});

// The code step before the scripts: the plain field, and a second tap on "Entrar" while the first is slow.
async function codeStepWithoutScripts(page: Page, email: string) {
  await createAccount(email);
  await named(email, "Sin Guion Ñandú");
  await page.route(scripts, (r) => r.abort());
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  await page.getByLabel("Código").fill(await latestCode(email, 0));
}
const signedIn = async (page: Page) =>
  // The session itself, maybe in chunks; not the sign-in's own code-verifier cookie.
  (await page.context().cookies()).some((c) =>
    /^sb-[^-]+-auth-token(\.\d+)?$/.test(c.name),
  );

test("before the scripts, a second tap on 'Entrar' after the code was used says so, and offers a new one", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "webkit", "Chromium never sends the second tap");
  test.setTimeout(90_000);
  await codeStepWithoutScripts(
    page,
    `entrar-dos+${Date.now()}@mechaboard.test`,
  );
  const posted = await slowSecondTap(page, "Entrar", { lost: true });
  await expect(toast(page, "alert", "Ese código ya se usó.")).toBeVisible();
  expect(posted()).toBe(2);
  await expect(page).toHaveURL(/\/entrar\/codigo/);
  await expect(page.getByRole("button", { name: /Otro código/ })).toBeVisible();
  expect(await signedIn(page)).toBe(false);
});

test("before the scripts, a second tap on 'Entrar' after the first signed in lands where the person belongs", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "webkit", "Chromium never sends the second tap");
  test.setTimeout(90_000);
  await codeStepWithoutScripts(
    page,
    `entrar-dentro+${Date.now()}@mechaboard.test`,
  );
  const posted = await slowSecondTap(page, "Entrar");
  await expect(page).toHaveURL(/\/sin-taller/);
  expect(posted()).toBe(2);
  expect(await signedIn(page)).toBe(true);
});
