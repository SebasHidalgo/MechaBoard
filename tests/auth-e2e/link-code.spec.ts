import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Person } from "../support/damages";
import {
  codeField,
  codeMails,
  codeMinuteOver,
  linkCode,
  linked,
  linkHash,
  unlock,
} from "../support/link-code";
import { shots } from "../support/shots";
import { hears } from "../support/live";
import { expect, test } from "../support/test";
import { testIp } from "../support/unique";
import { WAIT_SAID } from "../support/wait-said";

// The link's code screen (docs/f2.md, R10, F2-J5): the sign-in's boxes, the wait until another code, the lock after ten wrong ones, and a device remembered for 7 days.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const { team } = arrange;

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
// Someone signed out, from a connection of their own: the try limit counts by IP.
async function guest(browser: Browser, { scripts = true } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-forwarded-for": testIp() },
  });
  opened.push(context);
  const page = await context.newPage();
  if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
  return page;
}

/** The link's codes so far, sent so many times over the last minutes: past the minute, never past the hour. */
const alreadySent = (path: string, times: number, minutesAgo: number) =>
  db.query(
    `INSERT INTO link_codes (shop_id, link_id, code_hash, email_hash, created_at, expires_at)
     SELECT l.shop_id, l.id, repeat('a', 64), repeat('b', 64), k.at, k.at + interval '10 minutes'
     FROM reception_links l, generate_series(1, $2::int),
          LATERAL (SELECT now() - make_interval(mins => $3::int) AS at) k
     WHERE l.token_hash = $1`,
    [linkHash(path), times, minutesAgo],
  );
const wrongBefore = (path: string, times: number) =>
  db.query(
    "UPDATE reception_links SET wrong_codes = $2 WHERE token_hash = $1",
    [linkHash(path), times],
  );
/** The browser's sessions on the link, as if begun that long ago. */
const sessionsAged = (path: string, by: string) =>
  db.query(
    `UPDATE link_sessions s SET created_at = s.created_at - $2::interval, expires_at = s.expires_at - $2::interval
     FROM reception_links l WHERE l.token_hash = $1 AND s.shop_id = l.shop_id AND s.link_id = l.id`,
    [linkHash(path), by],
  );
const wrongFor = (code: string) => (code === "000000" ? "111111" : "000000");
const boxes = (page: Page) => page.locator("form .grid-cols-6 > span");
const send = (page: Page) =>
  page.getByRole("button", { name: "Enviarme el código" });
const another = (page: Page) =>
  page.getByRole("button", { name: /^Enviar otro código/ });
const remember = (page: Page) =>
  page.getByRole("checkbox", { name: "Recordar este dispositivo por 7 días" });
const receiptTitle = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Recibimos su vehículo" });
async function askCode(page: Page, path: string, email: string) {
  await page.goto(path);
  const seen = await codeMails(email);
  await send(page).click();
  await expect(codeField(page)).toBeVisible();
  return linkCode(email, seen);
}

test("six boxes, as the sign-in's: the sixth digit sends the code, a wrong one empties them and says so, a pasted one opens the reception", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("cajas"));
  const page = await guest(browser);
  const code = await askCode(page, path, email);
  await expect(boxes(page)).toHaveCount(6);
  await expect(codeField(page)).toBeFocused();
  await expect(codeField(page)).toHaveAccessibleDescription(
    /Puede pegarlo completo\. Al completar el sexto dígito, se abre la recepción\./,
  );
  await shots(page, "codigo-cajas");
  await page.keyboard.type(wrongFor(code), { delay: 20 });
  await expect(codeField(page)).toHaveAccessibleDescription(
    /Ese código no es el correcto\./,
  );
  await expect(boxes(page)).toHaveText(["", "", "", "", "", ""]);
  await expect(codeField(page)).toHaveValue("");
  await shots(page, "codigo-malo");
  // The next digit: the problem was the code before's.
  await page.keyboard.type("1");
  await expect(codeField(page)).not.toHaveAccessibleDescription(
    /Ese código no es el correcto\./,
  );
  await page.keyboard.press("Backspace");
  await codeField(page).evaluate(
    (el, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    ` ${code.slice(0, 3)} ${code.slice(3)}`,
  );
  await expect(receiptTitle(page)).toBeVisible();
});

test("«Enviar otro código» counts its minute down and turns on by itself, without a reload", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("espera"));
  const page = await guest(browser);
  await page.clock.install();
  await askCode(page, path, email);
  await expect(another(page)).toBeDisabled();
  await expect(another(page)).toHaveText(/^Enviar otro código \(0:\d\d\)$/);
  await expect(page.getByText(/^Puede pedir otro código/)).toHaveCount(0);
  const stays = await page.evaluateHandle(() => document.body);
  await page.clock.runFor(61_000);
  await expect(another(page)).toBeEnabled();
  await expect(another(page)).toHaveText("Enviar otro código");
  expect(await stays.evaluate((b) => b.isConnected)).toBe(true);
  await codeMinuteOver(db, path);
  const seen = await codeMails(email);
  await another(page).click();
  await linkCode(email, seen);
  await expect(another(page)).toBeDisabled();
});

test("a longer wait, the hour's or the day's, says when instead of counting down, and turns on by itself too", async ({
  browser,
}) => {
  const { path } = await linked(arrange, await team("limite"));
  await alreadySent(path, 5, 20);
  const page = await guest(browser);
  await page.clock.install();
  await page.goto(path);
  const when = page.getByText(WAIT_SAID);
  await expect(when).toBeVisible();
  await expect(send(page)).toHaveCount(0);
  await shots(page, "codigo-limite");
  // The words are the server's too: the clock moves once React counts from it.
  await page.waitForFunction(() =>
    [...document.querySelectorAll("main form")].some((e) =>
      Object.keys(e).some((k) => k.startsWith("__reactFiber")),
    ),
  );
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await page.clock.runFor("36:00");
  await expect(
    page.getByRole("button", { name: /^Enviarme el código \(\d:\d\d\)$/ }),
  ).toBeDisabled();
  await page.clock.runFor("05:00");
  await expect(send(page)).toBeEnabled();
  await expect(when).toHaveCount(0);
});

test("a code that never arrived for lack of connection: said, the boxes empty again and «Recordar este dispositivo» as it was; the same code then opens, for 7 days", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("senal"));
  const page = await guest(browser);
  // Alone in the address, it ticks nothing.
  await page.goto(`${path}?recordar=1`);
  await expect(send(page)).toBeEnabled();
  const code = await askCode(page, `${path}?recordar=1`, email);
  await expect(remember(page)).not.toBeChecked();
  await remember(page).check();
  const lost = (r: Route) =>
    r.request().method() === "POST" ? r.abort() : r.continue();
  await page.route(`**${path}*`, lost);
  await codeField(page).pressSequentially(code);
  await expect(page.getByText("No se pudo completar")).toBeVisible();
  await expect(codeField(page)).toHaveValue("");
  await expect(boxes(page)).toHaveText(["", "", "", "", "", ""]);
  await expect(remember(page)).toBeChecked();
  await page.unroute(`**${path}*`, lost);
  await codeField(page).pressSequentially(code);
  await expect(receiptTitle(page)).toBeVisible();
  const [cookie] = (await page.context().cookies()).filter(
    (c) => c.name === "mb_enlace",
  );
  expect((cookie.expires - Date.now() / 1000) / 86_400).toBeGreaterThan(6.9);
});

test("a locked link never says to ask for a code: not at an old session's acceptance, nor after «Salir»", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("salebloqueado"));
  const page = await guest(browser);
  const code = await askCode(page, path, email);
  await remember(page).check();
  await codeField(page).pressSequentially(code);
  await expect(receiptTitle(page)).toBeVisible();
  await sessionsAged(path, "2 days");
  await wrongBefore(path, 10);
  const accept = page.getByRole("region", { name: "Revise y acepte" });
  await accept
    .getByRole("textbox", { name: "Su nombre completo" })
    .fill("Dora Ñ Bloqueada");
  await accept.getByRole("button", { name: "Acepto" }).click();
  await expect(accept).toContainText("Todavía no quedó aceptada");
  await expect(accept).toContainText("pídale al taller un enlace nuevo");
  await expect(accept).not.toContainText(/código nuevo|uno nuevo y/);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Este enlace está bloqueado" }),
  ).toBeVisible();
  await expect(page.getByText("Salió de la recepción")).toBeVisible();
  await expect(page.getByText(/pida otro código/)).toHaveCount(0);
  // «Acepto»'s own answer after a session ended, on a locked link.
  await page.goto(`${path}?acepto=sesion`);
  await expect(page.getByText("Su sesión terminó")).toBeVisible();
  await expect(page.getByText(/código nuevo/)).toHaveCount(0);
});

test("ten wrong codes in a row lock the link: the customer is told and may call; the shop sees it live, a mechanic does not, and «Reenviar enlace» opens again", async ({
  browser,
}) => {
  const t = await team("bloqueo");
  const { id, path, email } = await linked(arrange, t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(`/app/recepciones/${id}`);
  await expect(
    lucia.getByText("El cliente tiene un enlace activo."),
  ).toBeVisible();
  await hears(lucia, ":customers");
  const page = await guest(browser);
  await wrongBefore(path, 9);
  const code = await askCode(page, path, email);
  await codeField(page).pressSequentially(wrongFor(code));
  await expect(
    page.getByRole("heading", { level: 1, name: "Este enlace está bloqueado" }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText(
    "Lo bloqueamos por seguridad",
  );
  await expect(
    page.getByRole("link", { name: "Llamar al 2222-3333" }),
  ).toHaveAttribute("href", "tel:+50622223333");
  await expect(codeField(page)).toHaveCount(0);
  await expect(page.getByRole("button")).toHaveCount(0);
  await shots(page, "codigo-bloqueado");

  // Live: the page was open all along.
  await expect(
    lucia.getByText("Bloqueado por intentos fallidos", { exact: true }),
  ).toBeVisible();
  await expect(
    lucia.getByRole("list", { name: "Enlaces creados" }),
  ).toContainText(/Bloqueado por intentos fallidos el \d/);
  await expect(lucia.getByRole("region", { name: "Historial" })).toContainText(
    /Enlace bloqueado por intentos fallidos.*Después de 10 códigos equivocados seguidos, el \d/,
  );
  await shots(lucia, "recepcion-enlace-bloqueado");
  const mario = await as(browser, t.mechanic);
  await mario.goto(`/app/recepciones/${id}`);
  await expect(
    mario.getByRole("heading", { level: 1, name: /Recepción R-/ }),
  ).toBeVisible();
  await expect(mario.getByText(/[Bb]loqueado/)).toHaveCount(0);

  await lucia
    .context()
    .route("https://wa.me/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<title>WhatsApp</title>" }),
    );
  await lucia.getByRole("button", { name: "Reenviar enlace" }).click();
  await lucia.getByRole("button", { name: "Sí, reenviar" }).click();
  const field = lucia.getByRole("textbox", { name: "Enlace del cliente" });
  await expect(field).toHaveValue(/\/r\/[\w-]{43}$/);
  await expect(
    lucia.getByText("Bloqueado por intentos fallidos", { exact: true }),
  ).toHaveCount(0);
  const fresh = new URL(await field.inputValue()).pathname;
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Este enlace no está disponible" }),
  ).toBeVisible();
  await unlock(page, fresh, email);
});

test("«Recordar este dispositivo por 7 días»: off at first, kept through a wrong code; days later the reception opens, and «Acepto» asks a new code where it is, then goes on", async ({
  browser,
}) => {
  const { id, path, email } = await linked(arrange, await team("recordar"));
  const page = await guest(browser);
  const code = await askCode(page, path, email);
  await expect(remember(page)).not.toBeChecked();
  await expect(remember(page)).toHaveAccessibleDescription(
    "Solo en un celular o computadora que usa solo usted.",
  );
  await remember(page).check();
  await codeField(page).pressSequentially(wrongFor(code));
  await expect(codeField(page)).toHaveAccessibleDescription(
    /Ese código no es el correcto\./,
  );
  await expect(remember(page)).toBeChecked();
  await codeField(page).pressSequentially(code);
  await expect(receiptTitle(page)).toBeVisible();
  const [cookie] = (await page.context().cookies()).filter(
    (c) => c.name === "mb_enlace",
  );
  const days = (cookie.expires - Date.now() / 1000) / 86_400;
  expect(days).toBeGreaterThan(6.9);
  expect(days).toBeLessThan(7.1);

  // A page left open past the 30 minutes: its «Acepto» accepts nothing, and says what is missing.
  await sessionsAged(path, "2 days");
  const accept = page.getByRole("region", { name: "Revise y acepte" });
  await accept
    .getByRole("textbox", { name: "Su nombre completo" })
    .fill("Dora Ñ Recordada");
  await accept.getByRole("button", { name: "Acepto" }).click();
  await expect(accept).toContainText("Todavía no quedó aceptada");
  // Opened again: the reception, no code; the acceptance alone asks one, and takes no one there by itself.
  await page.goto(path);
  await expect(receiptTitle(page)).toBeVisible();
  await expect(accept).toContainText(
    "Para aceptar hace falta un código de los últimos 30 minutos.",
  );
  await expect(accept.getByRole("button", { name: "Acepto" })).toHaveCount(0);
  await shots(page, "acepto-renovar");
  await codeMinuteOver(db, path);
  const seen = await codeMails(email);
  await page.goto(path);
  await send(page).click();
  await expect(codeField(page)).toBeVisible();
  await expect(codeField(page)).toBeInViewport();
  await expect(remember(page)).toHaveCount(0);
  await shots(page, "acepto-codigo");
  await codeField(page).pressSequentially(await linkCode(email, seen));
  const name = accept.getByRole("textbox", { name: "Su nombre completo" });
  await expect(name).toBeVisible();
  await expect(name).toBeInViewport();
  await name.fill("Dora Ñ Recordada");
  await accept.getByRole("button", { name: "Acepto" }).click();
  await expect(
    page.getByText("Listo: usted aceptó esta recepción"),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT accepted_by FROM receptions WHERE id = $1",
    [id],
  );
  expect(rows[0].accepted_by).toBe("Dora Ñ Recordada");
});

test("without scripts: one field, «Confirmar» and the wait's time; the box remembers, a wrong code keeps it, and the acceptance asks its new code too", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("singuion"));
  const page = await guest(browser, { scripts: false });
  const code = await askCode(page, path, email);
  await expect(boxes(page)).toHaveCount(0);
  // Nothing sends itself here, so nothing says it does (F2-K2).
  await expect(page.getByText("Puede pegarlo completo.")).toBeVisible();
  await expect(page.getByText(/sexto dígito, se abre/)).toBeHidden();
  await expect(codeField(page)).not.toHaveAccessibleDescription(/sexto dígito/);
  await expect(page.getByText(WAIT_SAID)).toBeVisible();
  await expect(another(page)).toHaveCount(0);
  await remember(page).check();
  const confirm = page.getByRole("button", { name: "Confirmar" });
  await codeField(page).fill(wrongFor(code));
  await confirm.click();
  await expect(codeField(page)).toHaveAccessibleDescription(
    /Ese código no es el correcto\./,
  );
  await expect(remember(page)).toBeChecked();
  await expect(codeField(page)).toBeInViewport({ ratio: 1 });
  // Pasted with its spaces.
  await codeField(page).fill(` ${code.slice(0, 3)} ${code.slice(3)}`);
  await confirm.click();
  await expect(receiptTitle(page)).toBeVisible();
  await sessionsAged(path, "1 hour");
  await codeMinuteOver(db, path);
  await page.goto(path);
  await expect(receiptTitle(page)).toBeVisible();
  const seen = await codeMails(email);
  await send(page).click();
  await expect(page).toHaveURL(/\?codigo=enviado#renovar$/);
  await expect(codeField(page)).toBeInViewport({ ratio: 1 });
  const fresh = await linkCode(email, seen);
  await codeField(page).fill(wrongFor(fresh));
  await confirm.click();
  // The page opens at the field and its problem (F2-K).
  await expect(page).toHaveURL(/\?codigo=mal#codigo$/);
  await expect(codeField(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("Ese código no es el correcto.")).toBeInViewport({
    ratio: 1,
  });
  await codeField(page).fill(fresh);
  await confirm.click();
  await expect(page).toHaveURL(/#acepto$/);
  await expect(
    page.getByRole("textbox", { name: "Su nombre completo" }),
  ).toBeVisible();
});

// F2-K: ticked before the page runs, a failed send still brings it back ticked.
test("«Recordar este dispositivo» ticked before the scripts arrive stays through a failed send", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("antes"));
  const page = await guest(browser);
  const code = await askCode(page, path, email);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(NO_SCRIPTS, async (r) => (await held, r.continue()));
  await page.goto(path, { waitUntil: "commit" });
  await remember(page).check();
  await expect(boxes(page)).toHaveCount(0);
  release();
  await expect(boxes(page)).toHaveCount(6);
  await page.route(`**${path}*`, (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await codeField(page).pressSequentially(code);
  await expect(page.getByText("No se pudo completar")).toBeVisible();
  await expect(remember(page)).toBeChecked();
});

test("the scripts arriving move nothing on the code's screen: the boxes and the countdown take the room of the field and the text", async ({
  browser,
}) => {
  const { path, email } = await linked(arrange, await team("quieto"));
  const page = await guest(browser);
  await askCode(page, path, email);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(NO_SCRIPTS, async (r) => (await held, r.continue()));
  await page.goto(path, { waitUntil: "commit" });
  const confirm = page.getByRole("button", { name: "Confirmar" });
  const notYours = page.getByText("¿Ese no es su correo?");
  await expect(notYours).toBeAttached();
  await expect(page.getByText(/^Puede pedir otro código/)).toBeVisible();
  // Every face in first, each loaded by itself: WebKit's `fonts.ready` waits for the held scripts.
  await page.evaluate(() =>
    Promise.all([...document.fonts].map((f) => f.load().catch(() => null))),
  );
  const tops = () =>
    Promise.all(
      [confirm, notYours].map((l) =>
        l.evaluate((e) => e.getBoundingClientRect().top + window.scrollY),
      ),
    );
  const before = await tops();
  release();
  await expect(boxes(page)).toHaveCount(6);
  await expect(another(page)).toBeDisabled();
  await page.unroute(NO_SCRIPTS);
  expect(await tops()).toEqual(before);
});
