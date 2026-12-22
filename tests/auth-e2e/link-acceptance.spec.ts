import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { TERMS_VERSION, termsText } from "../../src/lib/acceptance";
import { plateShown } from "../../src/lib/customer-display";
import { signIn } from "../support/auth";
import { codeMinuteOver, unlock } from "../support/link-code";
import { arranged, chipOf, type Person, stepUrl } from "../support/damages";
import { typeEstimate } from "../support/pickers";
import { ANSWERED, TO_CUSTOMER } from "../support/received";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { mobile, stamp, testIp } from "../support/unique";

// Accepting through the link (docs/f2.md, R14, F2-J3, F2-J4): received «por enlace», pending; the customer's code, then «Acepto», once; voided, expired, erased; live, Inicio's list, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);
type Team = Awaited<ReturnType<typeof team>>;

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person, width = 390) {
  const context = await browser.newContext({
    viewport: { width, height: width > 500 ? 900 : 844 },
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
  });
  opened.push(context);
  const ip = testIp();
  const tab = async () => {
    const page = await context.newPage();
    await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
    if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
    return page;
  };
  return { first: await tab(), another: tab };
}

/** A draft with every required step answered: step 8, receiving, is next. */
async function atReceiving(t: Team) {
  const d = await draft(t);
  await written(
    t.reception,
    `UPDATE receptions SET ${ANSWERED}, damages = '[]', step = 7 WHERE id = $1 RETURNING id`,
    [d.id],
  );
  const plate = (
    await db.query("SELECT plate FROM vehicles WHERE id = $1", [d.vehicle])
  ).rows[0].plate as string;
  return { ...d, plate: plateShown(plate, false) };
}
/** A customer's address of its own in the stack's Mailpit: the link's codes go there (F2-J4). */
const mailbox = (tag: string) => `dora.${tag}.${stamp()}@example.com`;
/** Received by reception, the customer not there: pending their «Acepto»; their email set, which the link's code needs. */
async function receivedPending(t: Team) {
  const d = await atReceiving(t);
  const email = mailbox("pendiente");
  await written(
    t.owner,
    "UPDATE customers SET email = $2 WHERE id = (SELECT customer_id FROM vehicles WHERE id = $1) RETURNING id",
    [d.vehicle, email],
  );
  await written(
    t.reception,
    `UPDATE receptions SET ${TO_CUSTOMER}, status = 'received', accepted_via = 'link', terms_version = $2, terms_text = $3 WHERE id = $1 RETURNING id`,
    [
      d.id,
      TERMS_VERSION,
      termsText(TERMS_VERSION, { name: `Taller Ñ`, phone: "2222-3333" }),
    ],
  );
  return { ...d, email };
}
const row = (id: string) =>
  db
    .query(
      "SELECT status, accepted_via, accepted_by, accepted_at, terms_version FROM receptions WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);

const receptionPage = (id: string) => `/app/recepciones/${id}`;
// The page's state, beside its title: the acceptance card says it too while the link waits (F2-J4).
const pendingBadge = (page: Page) =>
  page
    .getByRole("heading", { level: 1 })
    .getByText("Pendiente de aceptación", { exact: true });
const delivery = (page: Page) => page.getByRole("region", { name: "Entrega" });
const awaiting = (page: Page) =>
  page.getByRole("region", { name: "Esperan aceptación" });
/** «Crear enlace» on the reception's page, or «Reenviar enlace» once one has ended, its WhatsApp tab on a stand-in: the link shown once. */
async function makeLink(page: Page, id: string, again = false) {
  await page.goto(receptionPage(id));
  if (again) {
    await page.context().route("https://wa.me/**", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<title>WhatsApp</title>",
      }),
    );
    const tab = page.context().waitForEvent("page");
    await page.getByRole("button", { name: "Reenviar enlace" }).click();
    await expect(
      toast(
        page,
        "status",
        "Enlace nuevo creado. Se abrió WhatsApp para enviarlo.",
      ),
    ).toBeVisible();
    await (await tab).close();
  } else {
    await page.getByRole("button", { name: "Crear enlace" }).click();
    await expect(toast(page, "status", "Enlace creado.")).toBeVisible();
  }
  const field = page.getByRole("textbox", { name: "Enlace del cliente" });
  await expect(field).toHaveValue(/\/r\/[\w-]{43}$/);
  return new URL(await field.inputValue()).pathname;
}
const nameField = (page: Page) =>
  page.getByRole("textbox", { name: "Su nombre completo" });
async function accept(page: Page, name: string) {
  await nameField(page).fill(name);
  await page.getByRole("button", { name: "Acepto" }).click();
}

test("the customer not there: step 8 receives it «por enlace» with their email, pending, the link inside the acceptance; they confirm their code and accept once; the shop hears it live and Inicio lets it go", async ({
  browser,
}) => {
  const t = await team("porenlace");
  const { id, plate } = await atReceiving(t);
  const owner = await as(browser, t.owner);
  await owner.goto("/app");
  await expect(awaiting(owner)).toContainText("Ninguna.");

  // Step 8: «aceptará por enlace» asks no name and no box; «Recibir» gives it its number.
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(id, 8));
  await chipOf(lucia, "El cliente no está: aceptará por enlace").click();
  await expect(
    lucia.getByRole("textbox", { name: "Nombre de quien acepta" }),
  ).toBeHidden();
  await expect(
    lucia.getByText(/^Al tocar «Recibir», la recepción queda con su número/),
  ).toBeVisible();
  // No email on the customer: step 8 asks for it, where the link's code goes (F2-J4).
  const email = mailbox("porenlace");
  const asked = lucia.getByRole("textbox", { name: "Correo del cliente" });
  await lucia.getByRole("button", { name: "Recibir" }).click();
  await expect(asked).toHaveAccessibleDescription(
    /^Escriba el correo del cliente: ahí le llega el código para abrir el enlace\./,
  );
  expect((await row(id)).status).toBe("draft");
  // Another customer has it: said as it is typed, and received all the same (F2-J5).
  await written(
    t.owner,
    "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Luis Ñ Pareja', $2, $3) RETURNING id",
    [t.shopId, `+506${mobile()}`, email],
  );
  await asked.fill(email.toUpperCase());
  await expect(asked).toHaveAccessibleDescription(
    /^Este correo también lo tiene Luis Ñ Pareja\./,
  );
  await shots(lucia, "recibir-por-enlace");
  await lucia.getByRole("button", { name: "Recibir" }).click();
  await expect(lucia).toHaveURL(new RegExp(`${receptionPage(id)}$`));
  await expect(
    toast(
      lucia,
      "status",
      "Vehículo recibido. Falta que el cliente acepte: envíele el enlace.",
      "success",
    ),
  ).toBeVisible();
  await expect(pendingBadge(lucia)).toBeVisible();
  await expect(lucia.getByText("El cliente aún no acepta")).toBeVisible();
  await expect(delivery(lucia)).toContainText("Pendiente de aceptación");
  expect(await row(id)).toMatchObject({
    status: "received",
    accepted_via: "link",
    accepted_by: null,
    accepted_at: null,
    terms_version: TERMS_VERSION,
  });
  await shots(lucia, "recepcion-pendiente");
  // The link lives in the acceptance it waits on, inside «Entrega» (F2-J4); no section of its own meanwhile.
  await expect(
    delivery(lucia).getByRole("button", { name: "Crear enlace" }),
  ).toBeVisible();
  await expect(
    lucia.getByRole("heading", { name: "Enlace del cliente" }),
  ).toHaveCount(0);
  // Inicio, open all along, lists it; a mechanic's never does.
  await expect(awaiting(owner)).toContainText(plate);
  await expect(awaiting(owner)).toContainText("Dora Ñ Daños");
  await shots(owner, "inicio-esperan");
  const mario = await as(browser, t.mechanic);
  await mario.goto("/app");
  await expect(
    mario.getByRole("heading", { name: "Esperan aceptación" }),
  ).toHaveCount(0);

  const path = await makeLink(lucia, id);
  const customer = await guest(browser);
  await unlock(customer.first, path, email);
  await expect(pendingBadge(customer.first)).toBeVisible();
  await expect(
    customer.first.getByText("Se la informamos después del diagnóstico."),
  ).toBeVisible();
  await expect(
    customer.first.getByText(`Texto que acepta, versión ${TERMS_VERSION}`),
  ).toBeVisible();
  await shots(customer.first, "enlace-aceptar");
  // A second tab of the same browser, its session too, open before the first accepts.
  const later = await customer.another();
  await later.goto(path);
  await accept(customer.first, "  Dora Ñ Daños Mora  ");
  await expect(
    customer.first.getByText("Listo: usted aceptó esta recepción"),
  ).toBeVisible();
  await expect(customer.first.locator("main")).toContainText(
    "Dora Ñ Daños Mora lo aceptó desde este enlace, el ",
  );
  await expect(pendingBadge(customer.first)).toHaveCount(0);
  await shots(customer.first, "enlace-aceptado");
  expect(await row(id)).toMatchObject({
    accepted_via: "link",
    accepted_by: "Dora Ñ Daños Mora",
    terms_version: TERMS_VERSION,
  });
  expect((await row(id)).accepted_at).not.toBeNull();

  // Once: the other tab's «Acepto» says it was accepted already.
  await accept(later, "Otra Persona");
  await expect(
    later.getByText("Esta recepción ya estaba aceptada"),
  ).toBeVisible();
  expect((await row(id)).accepted_by).toBe("Dora Ñ Daños Mora");

  // The shop, without a reload: its page and its history, and Inicio's list.
  await expect(pendingBadge(lucia)).toHaveCount(0);
  await expect(
    lucia.getByText(
      `Dora Ñ Daños Mora aceptó por enlace, con un código enviado a ${email}, el `,
    ),
  ).toBeVisible();
  // Accepted, the link goes back below «Entrega», where it sat before F2-J3.
  const linkHeading = lucia.getByRole("heading", {
    name: "Enlace del cliente",
  });
  await expect(linkHeading).toBeVisible();
  const [deliveryAt, linkAt] = await Promise.all([
    lucia.getByRole("heading", { name: "Entrega" }).boundingBox(),
    linkHeading.boundingBox(),
  ]);
  expect(deliveryAt!.y).toBeLessThan(linkAt!.y);
  await expect(
    delivery(lucia).getByRole("button", { name: /enlace/i }),
  ).toHaveCount(0);
  const history = lucia.getByRole("region", { name: "Historial" });
  await expect(history).toContainText("Aceptó por enlace");
  await expect(history).toContainText("Dora Ñ Daños Mora, el ");
  await expect(awaiting(owner)).toContainText("Ninguna.");
  await shots(lucia, "recepcion-aceptada-enlace");
});

test("a customer without an email: their link's page says the shop needs it and shows its phone; the reception asks for it inside the acceptance, and saved, the code goes there (F2-J4)", async ({
  browser,
}) => {
  const t = await team("sincorreo");
  const d = await receivedPending(t);
  const lucia = await as(browser, t.reception);
  // A link made before F2-J4 for a customer without an email: here, the email taken away after it.
  const path = await makeLink(lucia, d.id);
  await written(
    t.owner,
    "UPDATE customers SET email = NULL WHERE id = (SELECT customer_id FROM vehicles WHERE id = $1) RETURNING id",
    [d.vehicle],
  );
  const customer = await guest(browser);
  await customer.first.goto(path);
  await expect(
    customer.first.getByRole("heading", { name: "Confirme que es usted" }),
  ).toBeVisible();
  await expect(
    customer.first.getByText("El taller necesita su correo"),
  ).toBeVisible();
  await expect(
    customer.first.getByRole("link", { name: "Llamar al 2222-3333" }),
  ).toBeVisible();
  await expect(
    customer.first.getByRole("button", { name: "Enviarme el código" }),
  ).toHaveCount(0);
  await shots(customer.first, "enlace-sin-correo");

  // The reception's acceptance asks for it, where the link's actions wait; a typo is said at the field.
  await lucia.goto(receptionPage(d.id));
  await expect(
    delivery(lucia).getByText(
      /^Hace falta el correo del cliente: ahí le llega el código/,
    ),
  ).toBeVisible();
  await expect(
    delivery(lucia).getByRole("button", { name: "Reenviar enlace" }),
  ).toHaveCount(0);
  // The link the customer holds may still be revoked meanwhile.
  await expect(
    delivery(lucia).getByRole("button", { name: "Revocar" }),
  ).toBeVisible();
  const field = delivery(lucia).getByRole("textbox", {
    name: "Correo del cliente",
  });
  // F2-K: an address another customer has is said here too, as every email field says it; it stops nothing.
  const shared = mailbox("pareja");
  await written(
    t.owner,
    "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Luis Ñ Pareja', $2, $3) RETURNING id",
    [t.shopId, `+506${mobile()}`, shared],
  );
  await field.fill(shared);
  await expect(field).toHaveAccessibleDescription(
    /Este correo también lo tiene Luis Ñ Pareja\./,
  );
  await field.fill("dora.sin.correo");
  await expect(field).not.toHaveAccessibleDescription(/Luis Ñ Pareja/);
  await lucia.getByRole("button", { name: "Guardar correo" }).click();
  await expect(field).toHaveAccessibleDescription(
    /^Escriba un correo válido, como nombre@correo\.com\./,
  );
  await shots(lucia, "recepcion-sin-correo");
  const email = mailbox("sincorreo");
  await field.fill(email);
  await lucia.getByRole("button", { name: "Guardar correo" }).click();
  await expect(
    toast(
      lucia,
      "status",
      "Correo guardado. Ya puede crear el enlace.",
      "success",
    ),
  ).toBeVisible();
  await expect(
    delivery(lucia).getByRole("button", { name: "Reenviar enlace" }),
  ).toBeVisible();
  const saved = await db.query(
    "SELECT c.email FROM customers c JOIN vehicles v ON v.customer_id = c.id WHERE v.id = $1",
    [d.vehicle],
  );
  expect(saved.rows[0].email).toBe(email);

  // The same link now sends its code there.
  await unlock(customer.first, path, email);
  await expect(pendingBadge(customer.first)).toBeVisible();
});

test("without scripts the customer accepts with the form: a blank name is said at its field, then accepted", async ({
  browser,
}) => {
  const t = await team("singuion");
  const { id, email } = await receivedPending(t);
  const path = await makeLink(await as(browser, t.admin), id);
  const { first: page } = await guest(browser, { scripts: false });
  await unlock(page, path, email, { scripts: false });
  // Spaces pass the browser's check; the server and the database refuse them.
  await accept(page, "   ");
  await expect(nameField(page)).toHaveAccessibleDescription(
    /^Escriba su nombre completo, hasta 120 caracteres\./,
  );
  // The page opens at the field, not at its top (F2-K).
  await expect(page).toHaveURL(/\?acepto=nombre#firma$/);
  await expect(nameField(page)).toBeInViewport({ ratio: 1 });
  expect((await row(id)).accepted_at).toBeNull();
  await accept(page, "Dora Ñ Sin Guion");
  await expect(page).toHaveURL(/\?acepto=aceptada#top$/);
  await expect(
    page.getByText("Listo: usted aceptó esta recepción"),
  ).toBeInViewport({ ratio: 1 });
  expect((await row(id)).accepted_by).toBe("Dora Ñ Sin Guion");
});

test("an «Acepto» that fails says so, with and without scripts, and the next one goes through", async ({
  browser,
}) => {
  const t = await team("fallo");
  const { id, email } = await receivedPending(t);
  const path = await makeLink(await as(browser, t.admin), id);
  const failed = (page: Page) =>
    page.getByText("No se pudo enviar su aceptación");
  for (const scripts of [false, true]) {
    const { first: page } = await guest(browser, { scripts });
    await codeMinuteOver(db, path);
    await unlock(page, path, email, { scripts });
    // What the page showed, sent too long: the server refuses the form itself.
    await page
      .locator('input[name="seen"]')
      .evaluate((e: HTMLInputElement) => (e.value = "9".repeat(200)));
    await accept(page, "Dora Ñ Falla");
    // Where the page is: its top without the scripts, the form with them, its name as typed (F2-K).
    await expect(failed(page)).toBeInViewport({ ratio: 1 });
    await expect(failed(page)).toHaveCount(1);
    await expect(nameField(page)).toHaveValue(scripts ? "Dora Ñ Falla" : "");
    expect((await row(id)).accepted_at).toBeNull();
  }
  const { first: page } = await guest(browser);
  await codeMinuteOver(db, path);
  await unlock(page, path, email);
  await accept(page, "Dora Ñ Falla");
  await expect(
    page.getByText("Listo: usted aceptó esta recepción"),
  ).toBeVisible();
  await expect(failed(page)).toHaveCount(0);
});

// F2-K: each answer where the page opens. What was noted changed: reviewed again from the top, where it is said.
test("without scripts, «Cambió lo anotado» and a failed «Salir» are said where the page opens, its top; with them, a failed «Salir» at its button", async ({
  browser,
}) => {
  const t = await team("arriba");
  const { id, email } = await receivedPending(t);
  const path = await makeLink(await as(browser, t.admin), id);
  const { first: page } = await guest(browser, { scripts: false });
  await unlock(page, path, email, { scripts: false });
  await written(
    t.owner,
    "UPDATE receptions SET odometer_km = odometer_km + 1, odometer_unreadable = false WHERE id = $1 RETURNING id",
    [id],
  );
  await accept(page, "Dora Ñ Arriba");
  await expect(page).toHaveURL(/\?acepto=cambio#top$/);
  await expect(page.getByText("Cambió lo anotado")).toBeInViewport({
    ratio: 1,
  });
  expect((await row(id)).accepted_at).toBeNull();

  const out = (p: Page) => p.getByRole("button", { name: "Salir" });
  const stayed = (p: Page) => p.getByText("No se pudo salir");
  // A character the server refuses in any form (F2-G2): the request itself fails.
  await out(page).evaluate((button: HTMLButtonElement) => {
    const extra = document.createElement("input");
    extra.name = "extra";
    extra.value = "\0";
    extra.type = "hidden";
    button.form!.append(extra);
  });
  await out(page).click();
  await expect(page).toHaveURL(/\?salir=error#top$/);
  await expect(stayed(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("No se pudo enviar su aceptación")).toHaveCount(
    0,
  );

  const { first: phone } = await guest(browser);
  await codeMinuteOver(db, path);
  await unlock(phone, path, email);
  await phone.route(`**${path}*`, (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await out(phone).click();
  await expect(stayed(phone)).toBeInViewport({ ratio: 1 });
  await expect(phone.getByText("No se pudo enviar su aceptación")).toHaveCount(
    0,
  );
});

// F2-K, the review of F2-J5's fixes: a page older than a deploy never says to try again.
test("an «Acepto» the server no longer knows, after a deploy: the page says to load it again", async ({
  browser,
}) => {
  const t = await team("version");
  const { id, email } = await receivedPending(t);
  const path = await makeLink(await as(browser, t.admin), id);
  const { first: page } = await guest(browser);
  await unlock(page, path, email);
  await page.route(`**${path}*`, (r) =>
    r.request().method() === "POST"
      ? r.fulfill({
          status: 404,
          headers: { "x-nextjs-action-not-found": "1" },
          contentType: "text/plain",
          body: "Server action not found.",
        })
      : r.continue(),
  );
  await accept(page, "Dora Ñ Versión");
  await expect(
    page.getByText("Hay una versión nueva de esta página"),
  ).toBeVisible();
  await expect(nameField(page)).toHaveValue("Dora Ñ Versión");
  await expect(page.getByText("No se pudo enviar su aceptación")).toHaveCount(
    0,
  );
  const loaded = page.waitForEvent("load");
  await page.getByRole("button", { name: "Recargar" }).click();
  await loaded;
});

test("the scripts arriving move nothing on a received reception's page: «Agregar una foto» keeps its room before them", async ({
  browser,
}) => {
  const t = await team("quieta");
  const { id } = await receivedPending(t);
  const owner = await as(browser, t.owner);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await owner.route(NO_SCRIPTS, async (r) => (await held, r.continue()));
  await owner.goto(receptionPage(id), { waitUntil: "commit" });
  const voiding = owner.getByRole("link", { name: "Anular recepción" });
  await expect(voiding).toBeAttached();
  await expect(owner.getByText(/necesita JavaScript/)).toBeVisible();
  // Every face in first, each loaded by itself: WebKit's `fonts.ready` waits for the held scripts.
  await owner.evaluate(() =>
    Promise.all([...document.fonts].map((f) => f.load().catch(() => null))),
  );
  // Where it sits in the page, wherever the page is scrolled: a tap aimed there before the scripts lands there after.
  const top = () =>
    voiding.evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
  const before = await top();
  release();
  await expect(
    owner.getByRole("button", { name: "Agregar una foto" }),
  ).toBeVisible();
  await owner.unroute(NO_SCRIPTS);
  expect(await top()).toBe(before);
});

test("«Entrega»: the same room between each label and its value, and «Revocar» beside «Reenviar enlace» at 360 px, and on the edge once it wraps", async ({
  browser,
}) => {
  const t = await team("entrega");
  const { id } = await receivedPending(t);
  const owner = await as(browser, t.owner);
  await makeLink(owner, id);
  for (const width of [360, 1440]) {
    await owner.setViewportSize({ width, height: 800 });
    // From the label's words to the value's first line, whatever box a tap needs around them.
    const gaps = await delivery(owner)
      .locator("dl > div")
      .evaluateAll((rows) =>
        rows.map((row) => {
          const words = (e: Element) => {
            const r = document.createRange();
            const text = document
              .createTreeWalker(e, NodeFilter.SHOW_TEXT)
              .nextNode()!;
            r.selectNode(text);
            return r.getClientRects()[0];
          };
          const label = words(row.querySelector("dt")!);
          const value = words(row.querySelector("dd")!);
          return Math.round(
            (value.top + value.bottom) / 2 - (label.top + label.bottom) / 2,
          );
        }),
      );
    expect(gaps).toHaveLength(4);
    for (const g of gaps)
      expect(Math.abs(g - gaps[0]), `${width} px: ${gaps}`).toBeLessThanOrEqual(
        2,
      );
  }
  const at = () =>
    delivery(owner).evaluate((box) => {
      const [resend, revoke] = ["Reenviar enlace", "Revocar"].map((name) =>
        [...box.querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === name,
        )!,
      );
      const word = document.createRange();
      word.selectNodeContents(revoke);
      return {
        resend: resend.getBoundingClientRect(),
        revoke: word.getBoundingClientRect(),
      };
    });
  await owner.setViewportSize({ width: 360, height: 800 });
  const beside = await at();
  expect(beside.revoke.top).toBeLessThan(beside.resend.bottom);
  expect(beside.revoke.left).toBeGreaterThan(beside.resend.right);
  await owner.setViewportSize({ width: 320, height: 800 });
  const under = await at();
  expect(under.revoke.top).toBeGreaterThan(under.resend.bottom);
  expect(Math.abs(under.revoke.left - under.resend.left)).toBeLessThanOrEqual(
    1,
  );
});

test("corrected while it waits: the customer's page shows it, and an «Acepto» on the page as it was asks to review it again; voided, the session ends, and with a new code it can no longer be accepted", async ({
  browser,
}) => {
  const t = await team("cambio");
  const { id, email } = await receivedPending(t);
  const owner = await as(browser, t.owner);
  const path = await makeLink(owner, id);
  const { first: page } = await guest(browser);
  await unlock(page, path, email);

  // A correction while their page is open: the «Acepto» on what it showed asks again, and what changed is there.
  await owner.goto(`${receptionPage(id)}/corregir?paso=3`);
  await owner
    .getByLabel("Lo que dice el cliente")
    .fill("Ruido al frenar y vibra el volante.");
  await owner.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(
    toast(owner, "status", "Corrección guardada.", "success"),
  ).toBeVisible();
  await accept(page, "Dora Ñ Cambio");
  await expect(page.getByText("Cambió lo anotado")).toBeVisible();
  await expect(page.locator("main")).toContainText(
    "Ruido al frenar y vibra el volante.",
  );
  await expect(page.locator("main")).toContainText(/Corregido el /);
  expect((await row(id)).accepted_at).toBeNull();

  // Voided before their «Acepto»: the page says so, and nothing is accepted.
  await owner.goto(receptionPage(id));
  await owner.getByRole("link", { name: "Anular recepción" }).click();
  await owner.getByLabel("Por qué la anula").fill("Se recibió por error.");
  await owner.getByRole("button", { name: "Anular recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, anular" })
    .click();
  await expect(toast(owner, "status", "Recepción anulada.")).toBeVisible();
  // The shop's page no longer says it waits: nothing can accept it now.
  await expect(pendingBadge(owner)).toHaveCount(0);
  await expect(owner.getByText("El cliente aún no acepta")).toHaveCount(0);
  await expect(owner.getByText("El cliente no la aceptó.")).toBeVisible();
  // Voiding ended their session at once (F2-J4): the «Acepto» asks for a new code, and accepts nothing.
  await accept(page, "Dora Ñ Cambio");
  await expect(page.getByText("Su sesión terminó")).toBeVisible();
  expect((await row(id)).accepted_at).toBeNull();
  await codeMinuteOver(db, path);
  await unlock(page, path, email);
  await expect(page.getByText("Queda solo para consulta")).toBeVisible();
  await expect(page.getByRole("button", { name: "Acepto" })).toHaveCount(0);
  expect(await row(id)).toMatchObject({ status: "voided", accepted_at: null });
});

test("an expired link is replaced through «Reenviar enlace», and the new one accepts; an erasure ends it, and Inicio lets it go", async ({
  browser,
}) => {
  const t = await team("vencido");
  const { id, plate, email } = await receivedPending(t);
  const lucia = await as(browser, t.reception);
  const old = await makeLink(lucia, id);
  // Expired, as only the database's owner can set it.
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    await c.query(
      "UPDATE reception_links SET expires_at = now() - interval '1 minute' WHERE reception_id = $1",
      [id],
    );
    await c.query(
      "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
  const { first: page } = await guest(browser);
  await page.goto(old);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Este enlace no está disponible",
    }),
  ).toBeVisible();

  // «Reenviar enlace», in one tap: the new link, and the customer accepts with it.
  const fresh = await makeLink(lucia, id, true);
  expect(fresh).not.toBe(old);
  await unlock(page, fresh, email);
  await accept(page, "Dora Ñ Vencido");
  await expect(
    page.getByText("Listo: usted aceptó esta recepción"),
  ).toBeVisible();

  // Another, pending: the customer erased, its link ends and Inicio's list lets it go.
  const next = await receivedPending(t);
  const link = await makeLink(lucia, next.id);
  await lucia.goto("/app");
  await expect(awaiting(lucia)).toContainText(next.plate);
  await expect(awaiting(lucia)).not.toContainText(plate);
  const customer = (
    await db.query(
      "SELECT v.customer_id FROM receptions r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.id = $1",
      [next.id],
    )
  ).rows[0].customer_id as string;
  await written(
    t.owner,
    "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
    [customer],
  );
  await expect(awaiting(lucia)).toContainText("Ninguna.");
  await page.goto(link);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Este enlace no está disponible",
    }),
  ).toBeVisible();
});

test("the estimated date on the link: after the diagnosis until it is set, then the latest with when it was updated; the shop's landline offers WhatsApp once marked", async ({
  browser,
}) => {
  const t = await team("estimada");
  const { id, email } = await receivedPending(t);
  const owner = await as(browser, t.owner);
  const path = await makeLink(owner, id);
  const { first: page } = await guest(browser);
  await unlock(page, path, email);
  const block = page.getByRole("region", { name: /^Recibimos su vehículo/ });
  await expect(block).toContainText("Fecha estimada");
  await expect(block).toContainText(
    "Se la informamos después del diagnóstico.",
  );
  await expect(
    page.getByRole("link", { name: "Escribir al taller" }),
  ).toHaveCount(0);

  // Set on the reception's page, then changed: the link shows the latest, and when.
  await owner.goto(receptionPage(id));
  await owner.getByRole("link", { name: "Poner fecha estimada" }).click();
  await typeEstimate(owner, 2, "3:00 p. m.");
  await shots(owner, "fecha-estimada");
  await owner.getByRole("button", { name: "Guardar fecha estimada" }).click();
  await expect(
    toast(owner, "status", "Fecha estimada guardada.", "success"),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Cambiar fecha estimada" }).click();
  await typeEstimate(owner, 3, "11:00 a. m.");
  await owner.getByRole("button", { name: "Guardar fecha estimada" }).click();
  await expect(
    toast(owner, "status", "Fecha estimada guardada.", "success"),
  ).toBeVisible();
  await expect(
    owner.getByRole("region", { name: "Historial" }).getByRole("listitem"),
  ).toHaveCount(2);
  await shots(owner, "recepcion-fecha-historial");
  await page.reload();
  await expect(block).toContainText("11:00");
  await expect(block).toContainText(
    /Actualizada el \d{1,2} de \p{L}+ de \d{4}, /u,
  );
  await expect(block).not.toContainText("Se la informamos");
  await shots(page, "enlace-fecha");

  // The shop's landline marked «¿Este fijo tiene WhatsApp?» in Ajustes: «Escribir al taller».
  await owner.goto("/app/ajustes");
  await owner
    .getByRole("checkbox", { name: "¿Este fijo tiene WhatsApp?" })
    .check();
  await owner.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(owner.getByText("Datos del taller guardados.")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Escribir al taller" }),
  ).toHaveAttribute("href", /^https:\/\/wa\.me\/50622223333\?text=/);
});
