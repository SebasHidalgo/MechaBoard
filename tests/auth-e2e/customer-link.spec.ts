import { randomUUID } from "node:crypto";
import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  codeField,
  codeMails,
  codeMinuteOver,
  linkCode,
  unlock,
} from "../support/link-code";
import { momentShown } from "../../src/lib/corrections";
import { arranged, type Person } from "../support/damages";
import { receiveAsOwner } from "../support/received";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { landline as landlineNumber, stamp, testIp } from "../support/unique";

// The customer's link (docs/f2.md, R10, F2-J, F2-J4): made and sent from the reception's page, opened signed out after a code by email, revoked, replaced; what it shows and never shows.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const STORAGE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1`;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);
const GUIDED = ["front", "back", "left", "right", "dashboard"];
const SECRETS = {
  idNumber: "109870654",
  notes: "Nota interna: cliente difícil.",
  broughtPhone: "+50687654321",
};

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person, width = 390) {
  // Chromium needs the clipboard permissions; WebKit refuses them (team.spec.ts).
  const context = await browser.newContext({
    viewport: { width, height: width > 500 ? 900 : 844 },
    ...(browser.browserType().name() === "chromium" && {
      permissions: ["clipboard-read", "clipboard-write"],
    }),
  });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
// Someone signed out, from a connection of their own: the try limit counts by IP.
async function guest(browser: Browser, { scripts = true, ip = testIp() } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  opened.push(context);
  const page = await context.newPage();
  // The page's own header: the fixture's per-test IP would win over the context's.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
  return page;
}

/** The person's own Auth session, as the browser keeps it. */
async function accessToken(page: Page) {
  const parts = (await page.context().cookies())
    .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  let value = parts.map((c) => c.value).join("");
  if (value.startsWith("base64-"))
    value = Buffer.from(value.slice(7), "base64url").toString();
  return (JSON.parse(value) as { access_token: string }).access_token;
}
/** A small JPEG, as the phone sends one. */
async function jpeg(page: Page) {
  const bytes = await page.evaluate(async () => {
    const c = new OffscreenCanvas(400, 300);
    const g = c.getContext("2d")!;
    g.fillStyle = "#c2410c";
    g.fillRect(0, 0, 400, 300);
    const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.7 });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  return new Uint8Array(bytes);
}

/** A received reception with its five photos, sent by reception's own session, and a customer holding every contact the link must never show. */
async function received(
  browser: Browser,
  label: string,
  { landline = false, photos = true } = {},
) {
  const t = await team(label);
  // Their own address in the stack's Mailpit, where the link's codes go (F2-J4).
  const email = `dora.${label.toLowerCase().replace(/[^a-z]/g, "")}.${stamp()}@example.com`;
  const d = await draft(t);
  const customer = (
    await db.query("SELECT customer_id FROM vehicles WHERE id = $1", [
      d.vehicle,
    ])
  ).rows[0].customer_id as string;
  await written(
    t.owner,
    `UPDATE customers SET email = $2, id_type = 'cedula_fisica', id_number = $3, notes = $4${landline ? `, phone = '+506${landlineNumber()}'` : ""} WHERE id = $1 RETURNING id`,
    [customer, email, SECRETS.idNumber, SECRETS.notes],
  );
  await written(
    t.reception,
    `UPDATE receptions SET brought_by_name = 'Beto Ñ', brought_by_phone = $2, damages = '[{"zone":"hood","kinds":["dent"]}]', belongings = '[{"item":"jack"}]', step = 6 WHERE id = $1 RETURNING id`,
    [d.id, SECRETS.broughtPhone],
  );
  if (photos) {
    const page = await as(browser, t.reception);
    const token = await accessToken(page);
    const bytes = await jpeg(page);
    for (const slot of GUIDED) {
      const id = randomUUID();
      const path = `${t.shopId}/${d.id}/${id}.jpg`;
      for (const name of [path, path.replace(".jpg", "-t.jpg")]) {
        const r = await fetch(`${STORAGE}/object/reception-photos/${name}`, {
          method: "POST",
          headers: {
            apikey: KEY,
            authorization: `Bearer ${token}`,
            "content-type": "image/jpeg",
          },
          body: bytes,
        });
        expect(r.status, await r.text()).toBe(200);
      }
      await written(
        t.reception,
        `INSERT INTO reception_photos (shop_id, id, reception_id, slot, path, thumb_path, bytes, width, height)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 400, 300) RETURNING id`,
        [
          t.shopId,
          id,
          d.id,
          slot,
          path,
          path.replace(".jpg", "-t.jpg"),
          bytes.length,
        ],
      );
    }
    await page.context().close();
  }
  await receiveAsOwner(db, "id = $1", [d.id]);
  const phone = (
    await db.query("SELECT phone FROM customers WHERE id = $1", [customer])
  ).rows[0].phone as string;
  return { t, id: d.id, customer, phone, email };
}
// A date received before F2-J3, which only the database's owner can write now: its line at the reception's time, as the migration wrote it.
async function datedBefore(id: string) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(
      "UPDATE receptions SET promised_at = now() + interval '1 day' WHERE id = $1",
      [id],
    );
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    const { rows } = await c.query<{ at: Date }>(
      "UPDATE reception_estimates e SET created_at = r.received_at FROM receptions r WHERE r.id = e.reception_id AND r.id = $1 RETURNING e.created_at AS at",
      [id],
    );
    await c.query("COMMIT");
    return rows[0].at;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
// Voided by the owner through «Anular recepción», as a person does (F2-H2).
async function voided(page: Page, id: string) {
  await page.goto(`/app/recepciones/${id}`);
  await page.getByRole("link", { name: "Anular recepción" }).click();
  await page.getByLabel("Por qué la anula").fill("Se recibió por error.");
  await page.getByRole("button", { name: "Anular recepción" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, anular" })
    .click();
  await expect(toast(page, "status", "Recepción anulada.")).toBeVisible();
}
const receptionPage = (id: string) => `/app/recepciones/${id}`;
const linkSection = (page: Page) =>
  page.locator("section").filter({
    has: page.getByRole("heading", { name: "Enlace del cliente" }),
  });
/** «Crear enlace» on the reception's page, or «Reenviar enlace» in one tap once the last one ended (F2-J3), its WhatsApp tab left on a stand-in: the link shown once. */
async function makeLink(page: Page, id: string) {
  await page.goto(receptionPage(id));
  const create = linkSection(page).getByRole("button", {
    name: "Crear enlace",
  });
  if (await create.count()) {
    await create.click();
    await expect(toast(page, "status", "Enlace creado.")).toBeVisible();
  } else {
    await page.context().route("https://wa.me/**", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<title>WhatsApp</title>",
      }),
    );
    await linkSection(page)
      .getByRole("button", { name: "Reenviar enlace" })
      .click();
  }
  const field = page.getByRole("textbox", { name: "Enlace del cliente" });
  await expect(field).toHaveValue(/\/r\/[\w-]{43}$/);
  return field.inputValue();
}
const path = (link: string) => new URL(link).pathname;
/** «Reenviar enlace» on the reception's page, as the phone's kind sends it: asked first, then the new link shown once. */
async function resend(page: Page, id: string, { whatsapp = true } = {}) {
  const chromium =
    page.context().browser()?.browserType().name() === "chromium";
  // Safari copies only inside the tap: the copies after the server's answer fail here, so only the one started in it can pass.
  if (!whatsapp && chromium)
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("late"));
      Document.prototype.execCommand = () => false;
    });
  await page.goto(receptionPage(id));
  // WhatsApp's own page stays out of the test: the tab opens on a stand-in.
  await page
    .context()
    .route("https://wa.me/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<title>WhatsApp</title>" }),
    );
  await linkSection(page)
    .getByRole("button", { name: "Reenviar enlace" })
    .click();
  const dialog = page.getByRole("dialog", { name: "¿Reenviar el enlace?" });
  await expect(dialog).toContainText(
    "El enlace que se le envió antes deja de servir de inmediato.",
  );
  const tab = whatsapp ? page.context().waitForEvent("page") : null;
  await dialog.getByRole("button", { name: "Sí, reenviar" }).click();
  await expect(
    toast(
      page,
      "status",
      whatsapp
        ? "Enlace nuevo creado. Se abrió WhatsApp para enviarlo."
        : "Enlace nuevo creado y copiado.",
    ),
  ).toBeVisible();
  const link = await page
    .getByRole("textbox", { name: "Enlace del cliente" })
    .inputValue();
  expect(link).toMatch(/\/r\/[\w-]{43}$/);
  if (tab) {
    const chat = await tab;
    await chat.waitForURL(/^https:\/\/wa\.me\//);
    const to = new URL(chat.url());
    expect(to.searchParams.get("text")?.endsWith(link)).toBe(true);
    expect(await chat.evaluate(() => window.opener)).toBeNull();
    await chat.close();
  } else if (chromium)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      link,
    );
  return link;
}

test("reception makes the link and sends it by WhatsApp or copies it; the customer opens it signed out, sees only the shop and why until their code, then the receipt, never anyone's contacts", async ({
  browser,
}) => {
  const { t, id, phone, email } = await received(browser, "Enlace");
  const dated = await datedBefore(id);
  const page = await as(browser, t.reception);
  const link = await makeLink(page, id);
  const { plate, number } = (
    await db.query(
      "SELECT v.plate, r.number FROM receptions r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.id = $1",
      [id],
    )
  ).rows[0] as { plate: string; number: number };
  const wa = page.getByRole("link", { name: "Enviar por WhatsApp" });
  const href = new URL((await wa.getAttribute("href"))!);
  expect(href.origin + href.pathname).toMatch(/^https:\/\/wa\.me\/5068\d{7}$/);
  const message = href.searchParams.get("text")!;
  expect(message).toMatch(/^Hola, le escribimos de Taller Ñ Enlace/);
  expect(message).toContain(`placa ${plate.replace(/^([A-ZÑ]+)/, "$1-")}`);
  expect(message.endsWith(link)).toBe(true);
  expect(message.length).toBeLessThan(500);
  await page.getByRole("button", { name: "Copiar enlace" }).click();
  await expect(toast(page, "status", "Enlace copiado.")).toBeVisible();
  // The trail: who made it, and until when it lives.
  await expect(
    linkSection(page).getByRole("list", { name: "Enlaces creados" }),
  ).toContainText(
    /Lo creó Lucía Enlace el .+Activo: vence el \d{1,2} de \p{L}+ de \d{4}\./u,
  );

  const customer = await guest(browser);
  const before = await codeMails(email);
  const answer = await customer.goto(path(link));
  expect(answer?.status()).toBe(200);
  expect(answer?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(answer?.headers()["referrer-policy"]).toBe("same-origin");
  expect(answer?.headers()["cache-control"]).toBe("private, no-store");
  await expect(customer.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  await expect(customer.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "Recepción en Taller Ñ Enlace",
  );
  // Before the code (F2-J4): the shop, why, and the address masked; nothing of the reception, in the HTML or the page's data.
  await expect(
    customer.getByRole("heading", { level: 1, name: "Confirme que es usted" }),
  ).toBeVisible();
  const gate = customer.locator("main");
  await expect(gate).toContainText(
    "Para proteger su información, antes de mostrarle esta recepción le enviamos un código a su correo.",
  );
  await expect(gate).toContainText("Se lo enviamos a d•••@example.com.");
  await expect(customer.locator("body")).toContainText("Tel. 2222-3333");
  const data = await customer.request.get(path(link), {
    headers: { RSC: "1" },
  });
  const gated = (await customer.content()) + (await data.text());
  for (const secret of [
    email,
    plate,
    `R-${String(number).padStart(4, "0")}`,
    "Ruido al frenar",
    "Capó",
    "Gata",
    "Ana Ñ Acepta",
    "Dora",
    "Fecha estimada",
    "Este enlace vence",
  ])
    expect(gated, secret).not.toContain(secret);
  // Opening it sent nothing, as WhatsApp's preview opening it must not; «Enviarme el código» sends one.
  expect(await codeMails(email)).toBe(before);
  await shots(customer, "enlace-puerta");
  await customer.getByRole("button", { name: "Enviarme el código" }).click();
  await expect(codeField(customer)).toBeVisible();
  await expect(customer.getByText("Vence en 10 minutos")).toBeVisible();
  const code = await linkCode(email, before);
  expect(await codeMails(email)).toBe(before + 1);
  await shots(customer, "enlace-puerta-codigo");
  // Back from the mail app, a live code opens the page at its field; pasted with its spaces, it is read.
  await customer.goto(path(link));
  await expect(codeField(customer)).toBeVisible();
  // The countdown: the scripts run, so the sixth digit sends it.
  await expect(
    customer.getByRole("button", { name: /^Enviar otro código/ }),
  ).toBeVisible();
  await codeField(customer).fill(` ${code.slice(0, 3)} ${code.slice(3)} `);
  await expect(
    customer.getByRole("heading", { level: 1, name: "Recibimos su vehículo" }),
  ).toBeVisible();
  const body = customer.locator("body");
  await expect(body).toContainText("Taller Ñ Enlace");
  await expect(body).toContainText("Tel. 2222-3333");
  await expect(body).toContainText("Ruido al frenar.");
  await expect(body).toContainText("Capó: golpe");
  await expect(body).toContainText("Gata");
  await expect(body).toContainText("Ana Ñ Acepta lo aceptó en el taller");
  await expect(body).toContainText("El cliente revisó y está de acuerdo.");
  // Received with its date, as before F2-J3: kept as its estimated date, set when it was received.
  await expect(body).toContainText("Fecha estimada");
  await expect(body).toContainText("Mañana");
  await expect(body).toContainText(`Actualizada el ${momentShown(dated)}`);
  // The shop's landline, unmarked: «Llamar» alone (F2-J3).
  await expect(
    customer.getByRole("link", { name: "Escribir al taller" }),
  ).toHaveCount(0);
  await expect(customer.getByRole("link", { name: "Llamar" })).toHaveAttribute(
    "href",
    "tel:+50622223333",
  );
  // Each fact once, its day as the app writes one (F2-J4): the shop's phone heads the page.
  await expect(body).toContainText(
    /Este enlace vence el \d{1,2} de \p{L}+ de \d{4}\./u,
  );
  await expect(
    customer.getByRole("region", { name: "¿Alguna duda?" }),
  ).not.toContainText("2222-3333");
  // What reaches the browser, the scripts' payload too: never shown, never sent.
  const sent = (await customer.content()) + (await body.innerText());
  for (const secret of [
    SECRETS.idNumber,
    "1-0987-0654",
    email,
    SECRETS.notes,
    "8765-4321",
    `${phone.slice(4, 8)}-${phone.slice(8)}`,
    phone.slice(4),
    "Beto",
    "Lucía",
  ])
    expect(sent, secret).not.toContain(secret);
  // The thumbnails arrive by short links signed for the guest; the full photo only when opened.
  const thumbs = customer.locator("section:has(> #fotos) img");
  await expect(thumbs).toHaveCount(5);
  for (const img of await thumbs.all()) {
    await expect(img).toHaveAttribute("src", /\/storage\/v1\/object\/sign\//);
    await expect
      .poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth))
      .toBeGreaterThan(0);
  }
  const full = customer.waitForResponse((r) =>
    /\/r\/[\w-]{43}\/fotos\/[0-9a-f-]{36}$/.test(r.url()),
  );
  await customer.getByRole("link", { name: "Abrir la foto: Frente" }).click();
  expect((await full).status()).toBe(302);
  await expect(customer.getByRole("dialog")).toBeVisible();
});

test("without scripts the receipt shows whole: the drawing, the thumbnails, and each photo opens by its own address", async ({
  browser,
}) => {
  const { t, id, email } = await received(browser, "Guion");
  const link = await makeLink(await as(browser, t.owner), id);
  const customer = await guest(browser, { scripts: false });
  await unlock(customer, path(link), email, { scripts: false });
  await expect(
    customer.getByRole("heading", { name: "Daños que ya tenía" }),
  ).toBeVisible();
  await expect(
    customer.locator('[data-zone="hood"][data-marked]').first(),
  ).toBeVisible();
  const thumbs = customer.locator("section:has(> #fotos) img");
  await expect(thumbs).toHaveCount(5);
  await expect
    .poll(() =>
      thumbs.first().evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(0);
  // Before the scripts a photo opens in a tab of its own: the route's short link, then Storage's photo.
  const [tab] = await Promise.all([
    customer.context().waitForEvent("page"),
    customer.getByRole("link", { name: "Abrir la foto: Atrás" }).click(),
  ]);
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/\/storage\/v1\/object\/sign\/.+\.jpg\?token=/);
  expect(
    await tab.evaluate(() => document.querySelector("img")?.naturalWidth),
  ).toBeGreaterThan(0);
});

test("revoked, replaced or wrong: the same page, nothing learned; a voided reception's link says «Anulada»; an erasure ends it at once", async ({
  browser,
}) => {
  const { t, id, customer, email } = await received(browser, "Revocar", {
    photos: false,
  });
  const owner = await as(browser, t.owner);
  const first = await makeLink(owner, id);
  const second = await resend(owner, id);
  expect(second).not.toBe(first);
  const visitor = await guest(browser);
  const unavailable = async (to: string) => {
    const r = await visitor.goto(to);
    // The same page and status for each, the 200 of a page streamed after its shell; never indexed.
    expect(r?.status(), to).toBe(200);
    expect(r?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await expect(
      visitor.getByRole("heading", {
        level: 1,
        name: "Este enlace no está disponible",
      }),
    ).toBeVisible();
    return visitor.locator("main").innerText();
  };
  const said = await unavailable(path(first));
  expect(await unavailable(`/r/${"x".repeat(43)}`)).toBe(said);
  expect(await unavailable(`/r/${id}`)).toBe(said);
  // Revoking asks first, and the trail says who and when.
  await linkSection(owner).getByRole("button", { name: "Revocar" }).click();
  await owner.getByRole("button", { name: "Sí, revocar" }).click();
  await expect(toast(owner, "status", "Enlace revocado.")).toBeVisible();
  await expect(
    linkSection(owner).getByRole("list", { name: "Enlaces creados" }),
  ).toContainText(
    /Revocado por Dueña Revocar el .+Reemplazado por Dueña Revocar el /s,
  );
  expect(await unavailable(path(second))).toBe(said);
  // A voided reception's link opens, said voided, its estimated date gone.
  await datedBefore(id);
  const third = await makeLink(owner, id);
  await unlock(visitor, path(third), email);
  const estimate = visitor.getByText("Fecha estimada", { exact: true });
  await expect(estimate).toBeVisible();
  const when = visitor.getByText(/^mañana, /i);
  await expect(when).toBeVisible();
  await voided(owner, id);
  // Voiding ended the session (F2-J4): a new code opens it again, said voided.
  await visitor.goto(path(third));
  await expect(
    visitor.getByRole("heading", { level: 1, name: "Confirme que es usted" }),
  ).toBeVisible();
  await codeMinuteOver(db, path(third));
  await unlock(visitor, path(third), email);
  await expect(visitor.getByText("Anulada", { exact: true })).toBeVisible();
  await expect(visitor.getByText("Queda solo para consulta")).toBeVisible();
  await expect(estimate).toHaveCount(0);
  await expect(when).toHaveCount(0);
  await expect(visitor.getByText("Se recibió por error.")).toHaveCount(0);
  // Erasing the customer ends it at once.
  await written(
    t.owner,
    "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
    [customer],
  );
  expect(await unavailable(path(third))).toBe(said);
});

// F2-K (docs/realtime.md): the link is live for whoever has the reception open.
test("a link made, replaced or revoked by one person reaches the other's open page; the one shown once goes when it no longer works", async ({
  browser,
}) => {
  const { t, id } = await received(browser, "envivo", { photos: false });
  const lucia = await as(browser, t.reception);
  const ana = await as(browser, t.admin);
  await lucia.goto(receptionPage(id));
  await ana.goto(receptionPage(id));
  const active = (page: Page) =>
    page.getByText("El cliente tiene un enlace activo.");
  const button = (page: Page, name: string) =>
    page.getByRole("button", { name, exact: true });
  const shownOnce = (page: Page) =>
    page.getByRole("textbox", { name: "Enlace del cliente" });
  await expect(button(ana, "Crear enlace")).toBeVisible();

  await button(lucia, "Crear enlace").click();
  await expect(shownOnce(lucia)).toBeVisible();
  await expect(active(ana)).toBeVisible();
  await expect(button(ana, "Crear enlace")).toHaveCount(0);

  // Ana revokes it: Lucía's panel, which still showed it, no longer offers a link that opens nothing.
  await button(ana, "Revocar").click();
  await ana.getByRole("button", { name: "Sí, revocar" }).click();
  await expect(toast(ana, "status", "Enlace revocado.")).toBeVisible();
  await expect(shownOnce(lucia)).toHaveCount(0);
  await expect(button(lucia, "Reenviar enlace")).toBeVisible();
  await expect(button(lucia, "Revocar")).toHaveCount(0);
});

test("a landline's customer gets «Copiar enlace» only; a mechanic never sees the link", async ({
  browser,
}) => {
  const { t, id } = await received(browser, "Fijo", {
    landline: true,
    photos: false,
  });
  const page = await as(browser, t.admin);
  await makeLink(page, id);
  await expect(
    page.getByRole("link", { name: "Enviar por WhatsApp" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Copiar enlace" }),
  ).toBeVisible();
  await expect(
    page.getByText("El teléfono del cliente es fijo y no tiene WhatsApp"),
  ).toBeVisible();
  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto(receptionPage(id));
  await expect(
    mechanic.getByRole("heading", { name: "Lo anotado" }),
  ).toBeVisible();
  await expect(
    mechanic.getByRole("heading", { name: "Enlace del cliente" }),
  ).toHaveCount(0);
});

test("a page that still offers WhatsApp after the phone became a landline: the server refuses the send and makes no link; drawn again, «Reenviar enlace» copies the new one and the old one stops", async ({
  browser,
}) => {
  const { t, id, customer, email } = await received(browser, "Reenvio", {
    photos: false,
  });
  const page = await as(browser, t.reception);
  const first = await makeLink(page, id);
  // The dialog holds the page as read, WhatsApp offered, while a second tab edits the phone.
  await page.goto(receptionPage(id));
  await linkSection(page)
    .getByRole("button", { name: "Reenviar enlace" })
    .click();
  const dialog = page.getByRole("dialog", { name: "¿Reenviar el enlace?" });
  await expect(dialog).toContainText("El nuevo se abre en WhatsApp");
  // A send that never reaches the server closes the tab the tap opened; the dialog stays for another try.
  const offline = (r: Route) =>
    r.request().method() === "POST" && r.request().headers()["next-action"]
      ? r.abort("internetdisconnected")
      : r.continue();
  await page.route("**/app/recepciones/**", offline);
  const lost = page.context().waitForEvent("page");
  await dialog.getByRole("button", { name: "Sí, reenviar" }).click();
  await expect(
    toast(
      page,
      "alert",
      "No hay conexión. Revise su internet e intente de nuevo.",
    ),
  ).toBeVisible();
  const left = await lost;
  await expect.poll(() => left.isClosed()).toBe(true);
  await expect(dialog).toBeVisible();
  await page.unroute("**/app/recepciones/**", offline);
  const other = await page.context().newPage();
  await editToLandline(other, customer);
  await other.close();
  const blank = page.context().waitForEvent("page");
  await dialog.getByRole("button", { name: "Sí, reenviar" }).click();
  await expect(
    toast(
      page,
      "alert",
      "El teléfono del cliente no tiene WhatsApp: no se creó un enlace nuevo.",
      "warning",
    ),
  ).toBeVisible();
  const tab = await blank;
  await expect.poll(() => tab.isClosed()).toBe(true);
  await expect(dialog).toHaveCount(0);
  const visitor = await guest(browser);
  await unlock(visitor, path(first), email);
  const second = await resend(page, id, { whatsapp: false });
  await expect(
    page.getByRole("link", { name: "Enviar por WhatsApp" }),
  ).toHaveCount(0);
  await visitor.goto(path(first));
  await expect(
    visitor.getByRole("heading", { name: "Este enlace no está disponible" }),
  ).toBeVisible();
  await unlock(visitor, path(second), email);
  await expect(
    linkSection(page).getByRole("list", { name: "Enlaces creados" }),
  ).toContainText(
    /Lo creó Lucía Reenvio el .+Activo: vence el .+Lo creó Lucía Reenvio el .+Reemplazado por Lucía Reenvio el /s,
  );
});

/** «Editar cliente» with a landline typed, as Guillermo did (F2-J2): the WhatsApp mark as it shows, then saved. */
async function editToLandline(page: Page, customer: string, mark = false) {
  await page.goto(`/app/clientes/${customer}/editar`);
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(landlineNumber());
  const box = page.getByRole("checkbox", { name: "Este fijo tiene WhatsApp" });
  await expect(box).toBeVisible();
  const shown = await box.isChecked();
  if (mark) await box.check();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  return shown;
}
/** WhatsApp offered, or not, on every screen that offers it by the phone: the customer's page, Clientes, the vehicle's owner, the link's panel. */
async function offered(
  page: Page,
  at: { customer: string; vehicle: string; reception: string },
  whatsapp: boolean,
) {
  const count = whatsapp ? 1 : 0;
  await page.goto(`/app/clientes/${at.customer}`);
  const data = page.getByRole("region", { name: "Datos" });
  await expect(data.getByText("Teléfono fijo", { exact: true })).toBeVisible();
  await expect(data.getByRole("link", { name: "WhatsApp" })).toHaveCount(count);
  await page.goto("/app/clientes");
  await expect(
    page.getByRole("link", { name: /Dora Ñ Daños/ }).getByText("WhatsApp"),
  ).toHaveCount(count);
  await page.goto(`/app/vehiculos/${at.vehicle}`);
  const owner = page.getByRole("region", { name: "Dueño" });
  await expect(owner.getByText("Teléfono fijo", { exact: true })).toBeVisible();
  await expect(owner.getByRole("link", { name: "WhatsApp" })).toHaveCount(
    count,
  );
  await makeLink(page, at.reception);
  await expect(
    page.getByRole("link", { name: "Enviar por WhatsApp" }),
  ).toHaveCount(count);
  await expect(
    page.getByText("El teléfono del cliente es fijo y no tiene WhatsApp"),
  ).toHaveCount(1 - count);
}

test("a mobile edited to a landline offers no WhatsApp anywhere, the mark starting unticked; marked, it offers WhatsApp", async ({
  browser,
}) => {
  const t = await team("Movil");
  const d = await draft(t);
  const customer = (
    await db.query("SELECT customer_id FROM vehicles WHERE id = $1", [
      d.vehicle,
    ])
  ).rows[0].customer_id as string;
  // A link needs the customer's email, where its code goes (F2-J4).
  await written(
    t.reception,
    "UPDATE customers SET email = $2 WHERE id = $1 RETURNING id",
    [customer, `movil.${stamp()}@example.com`],
  );
  const page = await as(browser, t.reception);
  const shown = await editToLandline(page, customer);
  // Received after the edit, as Guillermo did: the reception keeps no phone of its own.
  await written(
    t.reception,
    "UPDATE receptions SET damages = '[]', belongings = '[]', step = 6 WHERE id = $1 RETURNING id",
    [d.id],
  );
  await receiveAsOwner(db, "id = $1", [d.id]);
  const at = { customer, vehicle: d.vehicle, reception: d.id };
  await offered(page, at, false);
  expect(shown, "the mark as the landline showed it").toBe(false);
  await written(
    t.reception,
    "UPDATE reception_links SET revoked_at = now() WHERE reception_id = $1 AND revoked_at IS NULL RETURNING id",
    [d.id],
  );
  await editToLandline(page, customer, true);
  await offered(page, at, true);
});

test("past 30 wrong links an hour from one connection, every link answers «Demasiados intentos», the right one too", async ({
  browser,
}) => {
  const { t, id } = await received(browser, "Intentos", { photos: false });
  const link = await makeLink(await as(browser, t.reception), id);
  const ip = testIp();
  const visitor = await guest(browser, { ip });
  for (let i = 0; i < 30; i++) {
    const r = await visitor.request.get(`/r/${randomUUID()}${randomUUID()}`, {
      headers: { "x-forwarded-for": ip },
    });
    expect(await r.text()).toContain("Este enlace no está disponible");
  }
  await visitor.goto(path(link));
  await expect(
    visitor.getByRole("heading", { level: 1, name: "Demasiados intentos" }),
  ).toBeVisible();
  // Another connection opens it: its code is asked first.
  const other = await guest(browser);
  await other.goto(path(link));
  await expect(
    other.getByRole("heading", { level: 1, name: "Confirme que es usted" }),
  ).toBeVisible();
});
