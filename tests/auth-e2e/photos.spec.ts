import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import pg from "pg";
import { REVIEW_AGAIN } from "../../src/lib/acceptance";
import { PHOTO_MESSAGES } from "../../src/lib/photos";
import { cleanJpeg } from "../../src/server/photos/jpeg";
import { signIn } from "../support/auth";
import {
  arranged,
  next,
  STEP_8,
  stepRefused,
  stepSettled,
  stepUrl,
  type Person,
  type Team,
} from "../support/damages";
import { receiveAsOwner } from "../support/received";
import { hears, liveDoor, presence } from "../support/live";
import { literal } from "../support/regex";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { delivered } from "../support/delivered";

// Step 7, «Fotos» (F2-I; docs/f2.md, R9): the five, a damage's, the extra ones, the send and its retry, what is kept, who sees them, Storage's own refusals.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);

const PHONE = { width: 390, height: 844 };
const ROUTE = "**/app/recibir/foto";
const FIVE = ["Frente", "Atrás", "Lado izquierdo", "Lado derecho", "Tablero"];
const STORAGE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1`;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({ viewport: PHONE });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}

/** A draft with steps 2 to 6 answered, a dent on the hood: step 7 is next. */
async function atPhotos(t: Team) {
  const d = await draft(t);
  await written(
    t.reception,
    `UPDATE receptions SET damages = '[{"zone":"hood","kinds":["dent"]}]', belongings = '[]', step = 6 WHERE id = $1 RETURNING id`,
    [d.id],
  );
  return d;
}

const u16 = (n: number) => Buffer.from([n >> 8, n & 0xff]);
/** A phone's photo as it comes: 3000 × 2000, with EXIF holding a GPS latitude. */
async function phonePhoto(page: Page, hue = 20) {
  const bytes = await page.evaluate(async (h) => {
    const c = new OffscreenCanvas(3000, 2000);
    const g = c.getContext("2d")!;
    const fill = g.createLinearGradient(0, 0, 3000, 2000);
    fill.addColorStop(0, `hsl(${h} 70% 40%)`);
    fill.addColorStop(1, `hsl(${h + 120} 70% 60%)`);
    g.fillStyle = fill;
    g.fillRect(0, 0, 3000, 2000);
    const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, hue);
  // TIFF, little-endian: IFD0 points to a GPS IFD holding GPSLatitudeRef «N».
  const tiff = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x25, 0x88,
    0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 0x1a, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x02, 0x00, 0x02, 0x00, 0x00, 0x00,
    0x4e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const jpeg = Buffer.from(bytes);
  return Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff, 0xe1]),
    u16(exif.length + 2),
    exif,
    jpeg.subarray(2),
  ]);
}

// One listener per page for the whole test: removing and adding it between photos races Playwright's interception, and the phone's chooser opens unseen.
const queued = new WeakMap<Page, Buffer[]>();
/** A tap that opens the phone's chooser, and the file it gives. */
async function choose(
  page: Page,
  button: Locator,
  file: Buffer,
  how = (b: Locator) => b.click(),
) {
  let files = queued.get(page);
  if (!files) {
    const q: Buffer[] = [];
    queued.set(page, (files = q));
    page.on("filechooser", (c) => {
      const buffer = q.shift();
      if (buffer)
        void c.setFiles({
          name: "IMG_0001.JPG",
          mimeType: "image/jpeg",
          buffer,
        });
    });
  }
  files.push(file);
  await how(button);
  await expect.poll(() => files.length).toBe(0);
}
/** A slot's «Tomar foto», and the file the phone gives. */
const take = (page: Page, name: string, file: Buffer) =>
  choose(
    page,
    page.getByRole("button", { name: `Tomar la foto: ${name}` }),
    file,
  );
const shownPhoto = (page: Page, name: string) =>
  page.getByRole("img", { name: `Foto: ${name}`, exact: true });
async function takeFive(page: Page, file: Buffer) {
  for (const name of FIVE) {
    await take(page, name, file);
    await expect(shownPhoto(page, name)).toBeVisible();
  }
}
const rowsOf = (id: string) =>
  db
    .query<{
      id: string;
      slot: string;
      zone: string | null;
      path: string;
      thumb_path: string;
      width: number;
      height: number;
      created_by: string;
    }>(
      "SELECT id, slot, zone, path, thumb_path, width, height, created_by FROM reception_photos WHERE reception_id = $1",
      [id],
    )
    .then((r) => r.rows);
/** A short link's lifetime, from its token. */
function lifetime(url: string) {
  const token = new URL(url).searchParams.get("token")!;
  const claims = JSON.parse(
    Buffer.from(token.split(".")[1], "base64url").toString(),
  );
  return claims.exp - claims.iat;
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
// Without a session, the key alone: Storage's anonymous role.
const headers = (token: string | null, type: string) => ({
  apikey: KEY,
  ...(token && { authorization: `Bearer ${token}` }),
  "content-type": type,
});
/** Storage's own answer to an upload, with a session or none. */
const upload = (
  path: string,
  bytes: Buffer,
  token: string | null,
  type = "image/jpeg",
) =>
  fetch(`${STORAGE}/object/reception-photos/${path}`, {
    method: "POST",
    headers: headers(token, type),
    body: new Uint8Array(bytes),
  }).then(async (r) => ({ status: r.status, text: await r.text() }));
const sign = (path: string, token: string | null) =>
  fetch(`${STORAGE}/object/sign/reception-photos/${path}`, {
    method: "POST",
    headers: headers(token, "application/json"),
    body: JSON.stringify({ expiresIn: 60 }),
  }).then(async (r) => ({ status: r.status, text: await r.text() }));
/** A small JPEG, as the phone would send it after shrinking. */
async function smallPhoto(page: Page) {
  const bytes = await page.evaluate(async () => {
    const c = new OffscreenCanvas(400, 300);
    c.getContext("2d")!.fillRect(0, 0, 400, 300);
    const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.7 });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  return Buffer.from(bytes);
}
const filesOf = (shopId: string, id: string) =>
  db
    .query<{ name: string }>(
      "SELECT name FROM storage.objects WHERE bucket_id = 'reception-photos' AND name LIKE $1",
      [`${shopId}/${id}/%`],
    )
    .then((r) => r.rows.map((x) => x.name));

const FIVE_OR_NONE =
  "Tome las cinco fotos, o marque «No se pudieron tomar fotos» y diga por qué.";

test("the five photos on a phone: each shrunk and without its location, its progress, a failed send and its retry, a damage's on its mark, kept on leaving; thumbnails, and the full photo only when opened, by short links", async ({
  page,
}) => {
  const t = await team("fotos");
  const d = await atPhotos(t);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 7));
  await expect(
    page.getByRole("heading", { level: 2, name: "Fotos" }),
  ).toBeVisible();
  await expect(
    page.getByText("Paso 7 de 8", { exact: true }).filter({ visible: true }),
  ).toHaveCount(1);
  for (const name of FIVE)
    await expect(
      page.getByRole("button", { name: `Tomar la foto: ${name}` }),
    ).toBeVisible();

  // «Seguir» before any: the step's own message, the five and «none» marked; the step stays (F2-I2).
  await next(page);
  await stepRefused(page, FIVE_OR_NONE, "No se pudieron tomar fotos");
  expect(await rowsOf(d.id)).toEqual([]);

  const file = await phonePhoto(page);
  expect(file.includes(Buffer.from("Exif"))).toBe(true);
  // Held on its way: its progress shows, then its thumbnail.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(ROUTE, async (r) => {
    await held;
    await r.continue();
  });
  await take(page, "Frente", file);
  // Choosing a photo is acting on the step: the message goes.
  await stepSettled(page, FIVE_OR_NONE);
  await expect(
    page.getByRole("progressbar", { name: "Enviando la foto: Frente" }),
  ).toBeVisible();
  release();
  await expect(shownPhoto(page, "Frente")).toBeVisible();
  await page.unroute(ROUTE);

  // A failed send says so at its slot, and «Reintentar» sends the same photo again.
  await page.route(ROUTE, (r) => r.abort("failed"), { times: 1 });
  await take(page, "Atrás", file);
  await expect(
    page.getByRole("alert").filter({ hasText: PHOTO_MESSAGES.red }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(shownPhoto(page, "Atrás")).toBeVisible();
  // A failed send can also be taken off its slot, which is then empty again.
  await page.route(ROUTE, (r) => r.abort("failed"), { times: 1 });
  await take(page, "Lado izquierdo", file);
  await page
    .getByRole("button", {
      name: "Quitar la foto que no se envió: Lado izquierdo",
    })
    .click();
  await expect(page.getByText(PHOTO_MESSAGES.red)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Tomar la foto: Lado izquierdo" }),
  ).toBeVisible();
  for (const name of FIVE.slice(2)) {
    await take(page, name, file);
    await expect(shownPhoto(page, name)).toBeVisible();
  }
  await expect(page.getByText("5 de 5", { exact: true })).toBeVisible();
  // Never wider than the phone: a thumbnail keeps to its column.
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      ),
    )
    .toBe(true);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBe(0);
  // The dent's own photo, by its mark's number.
  await take(page, "Daño 1: Capó", file);
  await expect(shownPhoto(page, "1. Capó")).toBeVisible();

  // Kept as the phone shrank it: 1,600 px on its long side, no EXIF, by whom and when the server says.
  const rows = await rowsOf(d.id);
  expect(rows.map((r) => r.slot).sort()).toEqual([
    "back",
    "damage",
    "dashboard",
    "front",
    "left",
    "right",
  ]);
  for (const r of rows) {
    expect(Math.max(r.width, r.height)).toBe(1600);
    expect(r.created_by).toBe(t.reception.id);
    // One folder a photo: the photo and its thumbnail, named so (F2-I2).
    expect(r.path).toMatch(
      new RegExp(`^${t.shopId}/${d.id}/[0-9a-f-]{36}/photo\\.jpg$`),
    );
    expect(r.thumb_path).toBe(r.path.replace(/photo\.jpg$/, "thumb.jpg"));
  }
  // Storage holds each photo's two files, and nothing else: no copy, none of a send that failed.
  await expect
    .poll(async () => (await filesOf(t.shopId, d.id)).sort())
    .toEqual(rows.flatMap((r) => [r.path, r.thumb_path]).sort());
  const front = rows.find((r) => r.slot === "front")!;
  const stored = await page.request.get(`/app/fotos/${front.id}`);
  expect(stored.ok()).toBe(true);
  const bytes = await stored.body();
  expect(cleanJpeg(new Uint8Array(bytes))).toMatchObject({ width: 1600 });
  expect(bytes.includes(Buffer.from("Exif"))).toBe(false);
  expect(bytes.length).toBeLessThan(600_000);

  // Left and come back: what was sent is there.
  await page.getByRole("link", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page
    .getByRole("region", { name: "En curso" })
    .getByRole("link")
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=7$`));
  for (const name of FIVE) await expect(shownPhoto(page, name)).toBeVisible();

  // The summary: thumbnails only, a damage's beside its mark; the full photo loads when it is opened, by a one-minute link.
  const full: string[] = [];
  page.on("request", (r) => {
    if (/\/storage\/v1\/object\/sign\/.+\/photo\.jpg\?/.test(r.url()))
      full.push(r.url());
  });
  await next(page);
  await expect(page).toHaveURL(STEP_8);
  const photosRow = page.locator("dl > div").filter({
    has: page.getByText("Fotos", { exact: true }),
  });
  for (const name of FIVE)
    await expect(
      photosRow.getByRole("link", { name: `Abrir la foto: ${name}` }),
    ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Abrir la foto: Daño: Capó" }),
  ).toHaveCount(2);
  const thumb = await photosRow.locator("img").first().getAttribute("src");
  expect(thumb).toMatch(/\/thumb\.jpg\?token=/);
  // Loaded at once, never lazily: a link handed out again has only half its life left.
  await expect(page.locator('img[loading="lazy"]')).toHaveCount(0);
  expect(lifetime(thumb!)).toBe(600);
  expect(full).toEqual([]);
  // Opened in the viewer (F2-I2): only now the full photo, and the one beside it (F2-I3), by one-minute links.
  await photosRow.getByRole("link", { name: "Abrir la foto: Frente" }).click();
  await expect(page.getByRole("dialog", { name: "Frente" })).toBeVisible();
  await expect.poll(() => full.length).toBe(2);
  const back = rows.find((r) => r.slot === "back")!;
  for (const { path } of [front, back])
    expect(full).toContainEqual(
      expect.stringMatching(
        new RegExp(`/object/sign/reception-photos/${literal(path)}\\?token=`),
      ),
    );
  expect(full.map(lifetime)).toEqual([60, 60]);

  // A photo that could not open opens once it is closed and opened again.
  await page.keyboard.press("Escape");
  const dashboard = rows.find((r) => r.slot === "dashboard")!;
  await page.route(`**/app/fotos/${dashboard.id}`, (r) => r.abort(), {
    times: 1,
  });
  const tablero = photosRow.getByRole("link", {
    name: "Abrir la foto: Tablero",
  });
  const shown = page.getByRole("dialog", { name: "Tablero" });
  await tablero.click();
  await expect(
    shown.getByText(
      "Esta foto no se pudo abrir. Cierre y vuelva a intentarlo.",
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shown).toBeHidden();
  await tablero.click();
  await expect
    .poll(() =>
      shown
        .getByRole("img", { name: "Tablero" })
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBe(1600);

  // A damage's photo has two thumbnails: closed, focus goes back to the one it opened from (F2-I2's review).
  await page.keyboard.press("Escape");
  const damage = photosRow.getByRole("link", {
    name: "Abrir la foto: Daño: Capó",
  });
  await damage.click();
  await expect(page.getByRole("dialog", { name: "Daño: Capó" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(damage).toBeFocused();
});

test("«No se pudieron tomar fotos» and the slots hold each other both ways; its reason is asked; extra photos with a caption, four at most; a draft's photo taken out", async ({
  page,
  browserName,
}) => {
  const t = await team("ninguna");
  const d = await atPhotos(t);
  await signIn(page, t.admin.email);
  await page.goto(stepUrl(d.id, 7));
  const none = page.getByRole("checkbox", {
    name: "No se pudieron tomar fotos",
  });
  const chip = page
    .locator("label")
    .filter({ hasText: /^No se pudieron tomar fotos$/ });
  const frente = page.getByRole("button", { name: "Tomar la foto: Frente" });

  // Marked: the slots are held and say why; its reason is asked at its field.
  await chip.click();
  await expect(none).toBeChecked();
  await expect(frente).toHaveAttribute("aria-disabled", "true");
  await expect(frente).toHaveAccessibleDescription(
    "Desmarque «No se pudieron tomar fotos» para tomarlas.",
  );
  const why = page.getByRole("textbox", {
    name: "Por qué no se pudieron tomar",
  });
  await next(page);
  await expect(why).toHaveAccessibleDescription(
    "Diga por qué no se pudieron tomar las fotos.",
  );

  // Saved with its reason, then unmarked: a photo takes the reason's place, and the page stays the person's own, never another's save.
  await why.fill("La cámara no sirve.");
  await next(page);
  await expect(page).toHaveURL(STEP_8);
  await page.goto(stepUrl(d.id, 7));
  await expect(none).toBeChecked();
  await chip.click();
  await expect(none).not.toBeChecked();
  const file = await phonePhoto(page, 200);
  await take(page, "Frente", file);
  await expect(shownPhoto(page, "Frente")).toBeVisible();
  await expect(page.getByText(/guardó este paso/)).toHaveCount(0);
  await next(page);
  await stepRefused(page, FIVE_OR_NONE, "No se pudieron tomar fotos");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The box is held while a photo is there: not disabled, a tap reaches it, and it stays off.
  await expect(none).toHaveAttribute("aria-disabled", "true");
  await chip.click({ force: true });
  await expect(none).not.toBeChecked();
  await expect(
    page.getByRole("button", { name: "Agregar foto" }),
  ).not.toHaveAttribute("aria-disabled", "true");
  await expect(none).toHaveAccessibleDescription(
    "Hay fotos tomadas. Quítelas para marcar esto.",
  );

  // Extra photos, each with what it shows: four at most. The first one's answer is lost: its retry finds it recorded, never twice.
  const caption = page.getByRole("textbox", { name: /^Qué muestra/ });
  // WebKit hands Playwright a multipart body without its file, so route.fetch() forwards no photo there.
  const losing = browserName !== "webkit";
  let lose = losing;
  await page.route("**/app/recibir/foto", async (r) => {
    if (!lose) return r.continue();
    lose = false;
    await r.fetch();
    await r.abort();
  });
  const extras = async () =>
    (await rowsOf(d.id)).filter((r) => r.slot === "extra");
  // Without what it shows, no photo is asked for: the caption says so, at the field (F2-I2).
  await page.getByRole("button", { name: "Agregar foto" }).click();
  await expect(caption).toBeFocused();
  await expect(caption).toHaveAccessibleDescription(PHOTO_MESSAGES.leyenda);
  await caption.fill("Llanta");
  await expect(caption).not.toHaveAttribute("aria-invalid", "true");
  for (const [i, words] of [
    "Llanta de repuesto",
    "Silla de niño",
    "Rayón en el techo",
    "Antena doblada",
  ].entries()) {
    await caption.fill(words);
    // Enter in the caption is «Agregar foto».
    if (i === 2) await choose(page, caption, file, (c) => c.press("Enter"));
    else
      await choose(
        page,
        page.getByRole("button", { name: "Agregar foto" }),
        file,
      );
    if (i === 0 && losing) {
      await expect(page.getByText(PHOTO_MESSAGES.red)).toBeVisible();
      await expect.poll(extras).toHaveLength(1);
      await page.getByRole("button", { name: "Reintentar" }).click();
    }
    await expect(shownPhoto(page, words).first()).toBeVisible();
    if (i === 0) await expect.poll(extras).toHaveLength(1);
  }
  await expect(page.getByText("4 de 4", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Agregar foto" })).toHaveCount(
    0,
  );
  await expect
    .poll(async () => (await rowsOf(d.id)).filter((r) => r.slot === "extra"))
    .toHaveLength(4);

  // A draft's photo is taken out, and its files go with it.
  const frontRow = (await rowsOf(d.id)).find((r) => r.slot === "front")!;
  // With no connection first: it says so and stays; a photo that arrives takes what was said away.
  const out = page.getByRole("button", { name: "Quitar la foto: Frente" });
  const lost = toast(page, "alert", /^No hay conexión/);
  await page.context().setOffline(true);
  await out.click();
  await expect(lost).toBeVisible();
  await page.context().setOffline(false);
  await take(page, "Tablero", file);
  await expect(lost).toHaveCount(0);
  await out.click();
  await expect(
    toast(page, "status", "Se quitó la foto: Frente."),
  ).toBeVisible();
  await expect(frente).toBeVisible();
  await expect
    .poll(async () => {
      const files = await filesOf(t.shopId, d.id);
      return [frontRow.path, frontRow.thumb_path].filter((f) =>
        files.includes(f),
      );
    })
    .toEqual([]);
  expect((await rowsOf(d.id)).some((r) => r.slot === "front")).toBe(false);
});

// DANOS3: until the page was fetched again, a photo just sent opened in a new tab, and an extra one was not there.
test("a photo just sent opens in the viewer at once, a guided one and an extra one, before the page is fetched again", async ({
  page,
}) => {
  const t = await team("recien");
  const d = await atPhotos(t);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 7));
  const door = await liveDoor(page);
  const file = await phonePhoto(page, 40);
  const viewer = page.getByRole("dialog");
  await take(page, "Frente", file);
  await take(page, "Tablero", file);
  await page
    .getByRole("textbox", { name: /^Qué muestra/ })
    .fill("Llanta de repuesto");
  await choose(page, page.getByRole("button", { name: "Agregar foto" }), file);
  for (const [name, place] of [
    ["Llanta de repuesto", "3 de 3"],
    ["Frente", "1 de 3"],
  ]) {
    await page
      .getByRole("link", { name: `Abrir la foto: ${name}`, exact: true })
      .click();
    await expect(viewer).toHaveAccessibleName(name);
    await expect(viewer.getByText(place, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
  }
  expect(page.context().pages()).toHaveLength(1);

  // Fetched at last: the same three, once each.
  await door.release();
  await expect(
    page.getByRole("link", { name: "Abrir la foto: Llanta de repuesto" }),
  ).toHaveCount(1);
  await expect(page.getByText("1 de 4", { exact: true })).toBeVisible();
});

test("the photo viewer: a photo opens large over the page, its full photo loaded then; its X, a tap beside it or Esc close it, focus back on the thumbnail; arrows, the keyboard and a swipe move between them; still with reduced motion; a plain link without scripts (F2-I2)", async ({
  browser,
  baseURL,
}) => {
  const t = await team("fotos-visor");
  const d = await atPhotos(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id, 7));
  await takeFive(page, await phonePhoto(page));
  const viewer = page.getByRole("dialog");
  const thumb = (name: string) =>
    page.getByRole("link", { name: `Abrir la foto: ${name}` });

  await thumb("Frente").click();
  await expect(viewer).toHaveAccessibleName("Frente");
  await expect(
    viewer.getByRole("button", { name: "Cerrar la foto" }),
  ).toBeFocused();
  await expect(viewer.getByText("1 de 5", { exact: true })).toBeVisible();
  const full = viewer.getByRole("img", { name: "Frente" });
  await expect(full).toHaveAttribute("src", /\/app\/fotos\/[0-9a-f-]{36}$/);
  await expect
    .poll(() => full.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(1600);
  // The photo itself keeps it open.
  const box = (await viewer.locator("figure[data-shown]").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(viewer).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(viewer).toHaveAccessibleName("Atrás");
  await viewer.getByRole("button", { name: "Foto siguiente" }).click();
  await expect(viewer).toHaveAccessibleName("Lado izquierdo");
  await viewer.getByRole("button", { name: "Foto anterior" }).click();
  await expect(viewer).toHaveAccessibleName("Atrás");
  // A swipe to the left shows the next one.
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.8, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, y, { steps: 6 });
  await page.mouse.up();
  await expect(viewer).toHaveAccessibleName("Lado izquierdo");
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(thumb("Lado izquierdo")).toBeFocused();

  await thumb("Tablero").click();
  await viewer.getByRole("button", { name: "Cerrar la foto" }).click();
  await expect(viewer).toBeHidden();
  await expect(thumb("Tablero")).toBeFocused();

  // A tap beside the photo closes it; with reduced motion nothing moves.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await thumb("Frente").click();
  await expect(viewer).toBeVisible();
  expect(
    await viewer
      .locator("figure[data-shown]")
      .evaluate((f) => getComputedStyle(f).animationName),
  ).toBe("none");
  await page.mouse.click(box.x + 4, box.y + 4);
  await expect(viewer).toBeHidden();

  // Step 8's summary opens the same viewer, over all of them.
  await next(page);
  await expect(page).toHaveURL(STEP_8);
  await page.setViewportSize({ width: 1440, height: 900 });
  await thumb("Atrás").click();
  await expect(viewer).toHaveAccessibleName("Atrás");
  await expect(viewer.getByText("2 de 5", { exact: true })).toBeVisible();
  await expect
    .poll(() =>
      viewer
        .getByRole("img", { name: "Atrás" })
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBe(1600);
  await page.keyboard.press("Escape");

  // Without scripts a tap opens the photo itself, in a tab of its own.
  const plain = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  opened.push(plain);
  const still = await plain.newPage();
  await still.goto(stepUrl(d.id, 8));
  const [tab] = await Promise.all([
    plain.waitForEvent("page"),
    still.getByRole("link", { name: "Abrir la foto: Frente" }).click(),
  ]);
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/\/storage\/v1\/object\/sign\/reception-photos\//);
  await expect(still.getByRole("dialog")).toHaveCount(0);

  // Step 7 without scripts: the five sent show, and the person goes on; «none» is not offered (F2-I2).
  await still.goto(stepUrl(d.id, 7));
  await expect(still.getByText("Las cinco fotos ya están")).toBeVisible();
  await expect(
    still
      .getByRole("list", { name: "Fotos enviadas" })
      .getByRole("link", { name: /^Abrir la foto: / }),
  ).toHaveCount(5);
  await expect(
    still.getByRole("checkbox", { name: "No se pudieron tomar fotos" }),
  ).toHaveCount(0);
  await next(still);
  await expect(still).toHaveURL(STEP_8);
});

test("the viewer: the full photo fades in over its thumbnail, a quiet sign while it comes; the photos on either side load as it opens, and show sharp at once; with reduced motion no fade; five sent, no «Quitar» without scripts (F2-I3)", async ({
  browser,
  baseURL,
}) => {
  const t = await team("visor-suave");
  const d = await atPhotos(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id, 7));
  await takeFive(page, await phonePhoto(page));
  const viewer = page.getByRole("dialog");
  const thumb = (name: string) =>
    page.getByRole("link", { name: `Abrir la foto: ${name}` });
  const idOf = async (name: string) =>
    (await thumb(name).getAttribute("data-photo"))!;
  // Each full photo waits until the test lets it through; the files asked for, counted.
  const asked: string[] = [];
  const waiting = new Map<string, () => void>();
  await page.route("**/app/fotos/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!;
    asked.push(id);
    await new Promise<void>((go) => waiting.set(id, go));
    // Let through after the viewer closed: nothing waits for it any more.
    await route.continue().catch(() => {});
  });
  const release = async (id: string) => {
    await expect.poll(() => waiting.has(id)).toBe(true);
    waiting.get(id)!();
  };
  const shown = viewer.locator("figure[data-shown]");
  const full = shown.locator("img[alt]:not([alt=''])");
  const sign = viewer.locator("[data-loading-full]");
  // The full photo's first frame (its fade, the thumbnail under it), watched before the photo is let through so its load is never missed.
  const afterLoad = async () => {
    const watch = await full.evaluateHandle((img: HTMLImageElement) => ({
      seen: new Promise<{ opacity: number; thumb: string }>((done) =>
        img.addEventListener(
          "load",
          () => {
            const from = performance.now();
            const frame = () => {
              const opacity = Number(getComputedStyle(img).opacity);
              if (opacity > 0 || performance.now() - from > 3000)
                return done({
                  opacity,
                  thumb: getComputedStyle(img.previousElementSibling!)
                    .visibility,
                });
              requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
          },
          { once: true },
        ),
      ),
    }));
    return () => watch.evaluate((w) => w.seen);
  };
  // Read before the viewer opens: it hides the page behind it.
  const [front, back, left, dashboard] = await Promise.all(
    ["Frente", "Atrás", "Lado izquierdo", "Tablero"].map(idOf),
  );

  // Opened on the second: its photo and both beside it are asked for at once.
  await thumb("Atrás").click();
  await expect(viewer).toHaveAccessibleName("Atrás");
  await expect
    .poll(() => [...asked].sort())
    .toEqual([front, back, left].sort());
  await expect(shown.locator("img[alt='']")).toBeVisible();
  await expect(sign).toBeVisible();
  await expect(sign).toHaveText("Cargando la foto completa");
  const fading = await afterLoad();
  await release(back);
  const seen = await fading();
  expect(seen.opacity).toBeGreaterThan(0);
  expect(seen.opacity).toBeLessThan(1);
  expect(seen.thumb).toBe("visible");
  await expect(sign).toHaveCount(0);
  await expect
    .poll(() => full.evaluate((i) => getComputedStyle(i).opacity))
    .toBe("1");
  await expect(shown.locator("img[alt='']")).toBeHidden();

  // The next one came while this one showed: sharp at once, asked for once.
  await release(left);
  await release(front);
  await page.keyboard.press("ArrowRight");
  await expect(viewer).toHaveAccessibleName("Lado izquierdo");
  await expect(sign).toHaveCount(0);
  await expect(full).toHaveCSS("opacity", "1");
  expect(asked.filter((id) => id === left)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();

  // With reduced motion the full photo comes in place, without a fade.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await thumb("Tablero").click();
  await expect(viewer).toHaveAccessibleName("Tablero");
  const still = await afterLoad();
  await release(dashboard);
  expect((await still()).opacity).toBe(1);
  for (const go of waiting.values()) go();

  // Five sent: without scripts they go on, and none is offered to take out.
  const plain = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  opened.push(plain);
  const noScripts = await plain.newPage();
  await noScripts.goto(stepUrl(d.id, 7));
  await expect(noScripts.getByText("Las cinco fotos ya están")).toBeVisible();
  await expect(
    noScripts.getByRole("button", { name: /^Quitar la foto/ }),
  ).toHaveCount(0);
});

test("the viewer with one photo on a wide screen: the photo takes the viewer's width, its loading sign under it (F2-I3)", async ({
  browser,
}) => {
  const t = await team("visor-uno");
  const d = await atPhotos(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id, 7));
  await take(page, "Frente", await phonePhoto(page));
  await expect(shownPhoto(page, "Frente")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  let letGo = () => {};
  await page.route("**/app/fotos/*", async (route) => {
    await new Promise<void>((go) => (letGo = go));
    await route.continue().catch(() => {});
  });
  await page.getByRole("link", { name: "Abrir la foto: Frente" }).click();
  const viewer = page.getByRole("dialog", { name: "Frente" });
  const photo = (await viewer.locator("figure[data-shown]").boundingBox())!;
  expect(photo.width).toBeGreaterThan(1000);
  const sign = viewer.locator("[data-loading-full]");
  await expect(sign).toBeVisible();
  const at = (await sign.locator("span").boundingBox())!;
  expect(
    Math.abs(at.x + at.width / 2 - (photo.x + photo.width / 2)),
  ).toBeLessThan(2);
  expect(at.width).toBeLessThan(400);
  letGo();
  await expect(sign).toHaveCount(0);
});

test("without scripts, step 7 shows a photo already sent; short of five, only «No se pudieron tomar fotos» is offered, with none sent too (F2-I2); «Quitar» takes a photo out, so «none» can be marked (F2-I3)", async ({
  browser,
  baseURL,
}) => {
  const t = await team("fotos-sin");
  const d = await atPhotos(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id, 7));
  await take(page, "Frente", await phonePhoto(page));
  await expect(shownPhoto(page, "Frente")).toBeVisible();
  const plain = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  opened.push(plain);
  const still = await plain.newPage();
  await still.goto(stepUrl(d.id, 7));
  await expect(still.getByText("Las fotos necesitan JavaScript")).toBeVisible();
  await expect(
    still
      .getByRole("list", { name: "Fotos enviadas" })
      .getByRole("link", { name: "Abrir la foto: Frente" }),
  ).toBeVisible();
  await expect(
    still.getByRole("checkbox", { name: "No se pudieron tomar fotos" }),
  ).toBeAttached();

  // «Quitar» without scripts: the step again without it, said; then «none» and why go on (F2-I3).
  await still.getByRole("button", { name: "Quitar la foto: Frente" }).click();
  await expect(still).toHaveURL(/paso=7&aviso=foto-quitada$/);
  // Its toast streams in, placed by React's inline script: with JavaScript off it stays hidden, as every redirect's.
  await expect(still.getByText("Se quitó la foto.")).toBeAttached();
  await expect(still.getByRole("list", { name: "Fotos enviadas" })).toHaveCount(
    0,
  );
  expect(await rowsOf(d.id)).toEqual([]);
  await still
    .locator("label")
    .filter({ hasText: /^No se pudieron tomar fotos$/ })
    .click();
  await expect(
    still.getByRole("checkbox", { name: "No se pudieron tomar fotos" }),
  ).toBeChecked();
  await still
    .getByRole("textbox", { name: "Por qué no se pudieron tomar" })
    .fill("Sin luz en el taller.");
  await still.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(still).toHaveURL(STEP_8);

  // None sent: the step offers «No se pudieron tomar fotos».
  const none = await atPhotos(t);
  await still.goto(stepUrl(none.id, 7));
  await expect(still.getByText("Las fotos necesitan JavaScript")).toBeVisible();
  await expect(
    still.getByRole("checkbox", { name: "No se pudieron tomar fotos" }),
  ).toBeAttached();
});

test("two people send the same slot at once: the one recorded last stands on both pages, neither says «guardada», and the other's files go (F2-I2)", async ({
  browser,
  browserName,
}) => {
  // WebKit hands Playwright a multipart body without its file, so route.fetch() forwards no photo there.
  test.skip(browserName === "webkit", "route.fetch() drops WebKit's photo");
  const t = await team("fotos-a-la-vez");
  const d = await atPhotos(t);
  const lucia = await as(browser, t.reception);
  const admin = await as(browser, t.admin);
  await lucia.goto(stepUrl(d.id, 7));
  await admin.goto(stepUrl(d.id, 7));

  // Both take it on an empty slot. Lucía's is recorded first, but its answer reaches her page after the admin's took the slot.
  let go = () => {};
  const adminWaits = new Promise<void>((r) => (go = r));
  await admin.route(ROUTE, async (r) => {
    await adminWaits;
    await r.continue();
  });
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let recorded = () => {};
  const first = new Promise<void>((r) => (recorded = r));
  await lucia.route(ROUTE, async (r) => {
    const response = await r.fetch();
    recorded();
    await held;
    await r.fulfill({ response });
  });
  await take(admin, "Frente", await phonePhoto(admin, 200));
  await take(lucia, "Frente", await phonePhoto(lucia, 40));
  await first;
  go();
  const fronts = async () =>
    (await rowsOf(d.id)).filter((r) => r.slot === "front");
  await expect
    .poll(async () => (await fronts()).map((r) => r.created_by))
    .toEqual([t.admin.id]);
  release();

  const [stands] = await fronts();
  const its = new RegExp(literal(stands.thumb_path));
  for (const page of [lucia, admin]) {
    await expect(shownPhoto(page, "Frente")).toHaveAttribute("src", its);
    await expect(page.getByText(PHOTO_MESSAGES.guardada)).toHaveCount(0);
  }
  await expect
    .poll(async () => (await filesOf(t.shopId, d.id)).sort())
    .toEqual([stands.path, stands.thumb_path].sort());
});

test("live: one person's photos show on another's step 7; a photo changed after the box was ticked takes it off and says why", async ({
  browser,
}) => {
  const t = await team("fotos-vivo");
  const d = await atPhotos(t);
  const lucia = await as(browser, t.reception);
  const admin = await as(browser, t.admin);
  await lucia.goto(stepUrl(d.id, 7));
  await admin.goto(stepUrl(d.id, 7));
  for (const page of [lucia, admin]) await hears(page, `:reception:${d.id}`);
  await expect(presence(lucia)).toContainText(
    `${t.admin.name} también está en esta recepción`,
  );

  const file = await phonePhoto(admin, 90);
  await takeFive(admin, file);
  for (const name of FIVE) await expect(shownPhoto(lucia, name)).toBeVisible();
  await expect(lucia.getByText("5 de 5", { exact: true })).toBeVisible();

  await next(lucia);
  await expect(lucia).toHaveURL(STEP_8);
  await lucia
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
  const agreed = lucia.getByRole("checkbox", {
    name: "El cliente revisó y está de acuerdo",
  });
  await expect(agreed).toBeChecked();

  // The admin takes the front again: Lucía's box waits for the customer to see it; her viewer on the old one closes, focus on the new one's thumbnail.
  const front = lucia.getByRole("link", { name: "Abrir la foto: Frente" });
  await front.click();
  await expect(lucia.getByRole("dialog", { name: "Frente" })).toBeVisible();
  await choose(
    admin,
    admin.getByRole("button", { name: "Repetir la foto: Frente" }),
    await phonePhoto(admin, 300),
  );
  await expect(lucia.getByRole("dialog")).toBeHidden();
  await expect(front).toBeFocused();
  await expect(agreed).not.toBeChecked();
  await expect(agreed).toHaveAccessibleDescription(
    new RegExp(`^${literal(REVIEW_AGAIN.fotos)}`),
  );
});

test("each role: a mechanic never sends one and sees a received reception's in the viewer; a correction adds one, never removing what the customer saw; after an erasure only the owner and the admin see them, and the mechanic reads that they are restricted", async ({
  browser,
}) => {
  const t = await team("fotos-roles");
  const d = await atPhotos(t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id, 7));
  const file = await phonePhoto(lucia, 140);
  await takeFive(lucia, file);
  const front = (await rowsOf(d.id)).find((r) => r.slot === "front")!;

  // A mechanic's photo, sent as the page would: refused by the server, nothing kept.
  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto("/app");
  const small = await smallPhoto(mechanic);
  const refused = await mechanic.evaluate(
    async ({ shopId, receptionId, bytes }) => {
      const photo = new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
      const form = new FormData();
      form.set("shopId", shopId);
      form.set("receptionId", receptionId);
      form.set("slot", "front");
      form.set("photo", photo, "foto.jpg");
      form.set("thumb", photo, "miniatura.jpg");
      const r = await fetch("/app/recibir/foto", {
        method: "POST",
        body: form,
      });
      return { status: r.status, body: await r.json() };
    },
    { shopId: t.shopId, receptionId: d.id, bytes: Array.from(small) },
  );
  expect(refused).toEqual({
    status: 409,
    body: { ok: false, problem: "cerrada" },
  });
  expect(await rowsOf(d.id)).toHaveLength(5);

  await receiveAsOwner(db, "id = $1", [d.id]);
  const page = `/app/recepciones/${d.id}`;
  await mechanic.goto(page);
  await mechanic.getByRole("link", { name: "Abrir la foto: Frente" }).click();
  const viewer = mechanic.getByRole("dialog");
  await expect(viewer).toHaveAccessibleName("Frente");
  await expect(viewer.getByText("1 de 5", { exact: true })).toBeVisible();
  await mechanic.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(
    mechanic.getByRole("button", { name: "Agregar una foto" }),
  ).toHaveCount(0);
  expect((await mechanic.request.get(`/app/fotos/${front.id}`)).ok()).toBe(
    true,
  );

  // Reception adds one the day it was received, in a page of its own (Lucia's step 7 lands there by itself): marked as added after accepting; none is taken out.
  const counter = await lucia.context().newPage();
  await counter.goto(page);
  await counter
    .getByRole("textbox", { name: /^Qué muestra/ })
    .fill("Rayón que no se vio");
  await choose(
    counter,
    counter.getByRole("button", { name: "Agregar una foto" }),
    file,
  );
  const added = counter.getByRole("listitem").filter({
    has: counter.getByRole("link", {
      name: "Abrir la foto: Rayón que no se vio",
    }),
  });
  await expect(added).toContainText("Agregada después de aceptar");
  await expect(
    counter.getByRole("button", { name: /^Quitar la foto/ }),
  ).toHaveCount(0);
  expect(await rowsOf(d.id)).toHaveLength(6);

  // The customer erased: the owner and the admin still see them; the mechanic no longer.
  await delivered({ reception: d.id });
  await written(
    t.owner,
    "UPDATE customers SET erased_at = now() WHERE id = (SELECT customer_id FROM receptions WHERE id = $1) RETURNING id",
    [d.id],
  );
  await mechanic.goto(page);
  await expect(mechanic.getByText("Cliente borrado").first()).toBeVisible();
  // What the customer said and the photos are kept, out of the mechanic's sight: said so, never «Nada anotado» (F2-I2).
  await expect(
    mechanic.getByText("Restringido: lo ven solo Dueño y Administración.", {
      exact: true,
    }),
  ).not.toHaveCount(0);
  await expect(mechanic.getByText("Nada anotado")).toHaveCount(0);
  await expect(
    mechanic.getByRole("link", { name: /^Abrir la foto/ }),
  ).toHaveCount(0);
  expect((await mechanic.request.get(`/app/fotos/${front.id}`)).status()).toBe(
    404,
  );
  const admin = await as(browser, t.admin);
  await admin.goto(page);
  await expect(
    admin.getByRole("link", { name: "Abrir la foto: Frente" }),
  ).toBeVisible();
  expect((await admin.request.get(`/app/fotos/${front.id}`)).ok()).toBe(true);
});

test("Storage itself refuses: no session, another shop, a role that does not receive, a file that is not an image or too large, a link past its seconds; so does the app's route; a discarded draft's files are deleted", async ({
  browser,
}) => {
  const t = await team("fotos-storage");
  const other = await team("fotos-ajeno");
  const d = await atPhotos(t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id, 7));
  const file = await phonePhoto(lucia, 60);
  await take(lucia, "Frente", file);
  await expect(shownPhoto(lucia, "Frente")).toBeVisible();
  const front = (await rowsOf(d.id))[0];

  const jpeg = await (await lucia.request.get(`/app/fotos/${front.id}`)).body();
  const path = (name: string) => `${t.shopId}/${d.id}/${name}.jpg`;
  const mine = await accessToken(lucia);
  const stranger = await as(browser, other.reception);
  const theirs = await accessToken(stranger);
  const mechanic = await as(browser, t.mechanic);
  const mechanics = await accessToken(mechanic);

  // Writes: only who receives, for a draft of their own shop, a JPEG of 2 MB at most.
  for (const token of [null, theirs, mechanics]) {
    const answer = await upload(path(crypto.randomUUID()), jpeg, token);
    expect(answer.status).not.toBe(200);
    expect(answer.text).toMatch(/row-level security/i);
  }
  const text = await upload(
    path(crypto.randomUUID()),
    Buffer.from("not a photo"),
    mine,
    "text/plain",
  );
  expect(text.status).not.toBe(200);
  expect(text.text).toMatch(/mime type/i);
  const large = await upload(
    path(crypto.randomUUID()),
    Buffer.concat([jpeg, Buffer.alloc(2_200_000)]),
    mine,
  );
  expect(large.status).not.toBe(200);
  expect(large.text).toMatch(/size|large/i);
  // Reads: never without a session, nor from another shop.
  expect((await sign(front.path, null)).status).not.toBe(200);
  expect((await sign(front.path, theirs)).status).not.toBe(200);
  expect((await sign(front.path, mine)).status).toBe(200);
  expect((await stranger.request.get(`/app/fotos/${front.id}`)).status()).toBe(
    404,
  );
  // A link lives only its seconds: Storage refuses it after.
  const brief = (await fetch(
    `${STORAGE}/object/sign/reception-photos/${front.path}`,
    {
      method: "POST",
      headers: headers(mine, "application/json"),
      body: JSON.stringify({ expiresIn: 1 }),
    },
  ).then((r) => r.json())) as { signedURL: string };
  const briefly = () =>
    fetch(`${STORAGE}${brief.signedURL}`).then((r) => r.status);
  expect(await briefly()).toBe(200);
  await expect.poll(briefly, { timeout: 10_000 }).not.toBe(200);

  // The app's own checks before Storage: the page's origin, the person's shop, a JPEG it can read, 2 MB and 1,600 px at most.
  const origin = new URL(lucia.url()).origin;
  const small = await smallPhoto(lucia);
  const send = (
    photo: Buffer,
    more: Record<string, string> = {},
    from = origin,
  ) =>
    lucia.request.post(`${origin}/app/recibir/foto`, {
      headers: { origin: from },
      multipart: {
        shopId: t.shopId,
        receptionId: d.id,
        slot: "back",
        photo: { name: "foto.jpg", mimeType: "image/jpeg", buffer: photo },
        thumb: { name: "miniatura.jpg", mimeType: "image/jpeg", buffer: small },
        ...more,
      },
      maxRedirects: 0,
    });
  expect((await send(small, {}, "https://otro.example")).status()).toBe(403);
  expect((await send(small, {}, "null")).status()).toBe(403);
  const shopless = await send(small, { shopId: other.shopId });
  expect([shopless.status(), await shopless.json()]).toEqual([
    409,
    { ok: false, problem: "taller" },
  ]);
  expect((await send(Buffer.from("not a photo"))).status()).toBe(422);
  expect((await send(file)).status()).toBe(422);
  expect((await send(Buffer.alloc(2_200_000))).status()).toBe(413);
  expect(await rowsOf(d.id)).toHaveLength(1);

  // The app's own way in, without a session: the proxy sends it to the sign-in, no photo kept.
  const anonymous = await browser.newContext();
  opened.push(anonymous);
  const without = await anonymous.request.post(`${origin}/app/recibir/foto`, {
    headers: { origin },
    multipart: { shopId: t.shopId, receptionId: d.id, slot: "back" },
    maxRedirects: 0,
  });
  expect(without.status()).toBe(303);
  expect(without.headers().location).toMatch(/\/entrar/);
  expect(await rowsOf(d.id)).toHaveLength(1);

  // Discarded: the draft's photos go, and their files with them.
  expect(await filesOf(t.shopId, d.id)).toEqual(
    expect.arrayContaining([front.path, front.thumb_path]),
  );
  await lucia.getByRole("button", { name: "Descartar recepción" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await expect(lucia).toHaveURL(/\/app\/recibir$/);
  await expect.poll(() => filesOf(t.shopId, d.id)).toEqual([]);
  expect(await rowsOf(d.id)).toEqual([]);
});
