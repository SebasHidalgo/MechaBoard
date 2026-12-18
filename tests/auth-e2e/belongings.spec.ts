import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  arranged,
  next,
  stepRefused,
  stepSettled,
  stepUrl,
  STEP_7,
  withoutPhotos,
  type Person,
} from "../support/damages";
import { expect, test } from "../support/test";

// Step 6, «Pertenencias» (F2-G2; docs/f2.md, R8): the chips, how many, the person's own words, «No deja nada», the keyboard, no scripts, each role.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft, draftPast5, saved } = arranged(db);

const PHONE = { width: 390, height: 844 };
// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person, viewport = PHONE) {
  const context = await browser.newContext({ viewport });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
const item = (page: Page, name: string) =>
  page.getByRole("checkbox", { name, exact: true });
// A chip is its checkbox's label: a tap anywhere on its words.
const chip = (page: Page, name: string) =>
  page.locator("label").filter({ hasText: new RegExp(`^${name}$`) });
const count = (page: Page, name: string) =>
  page.getByRole("textbox", { name: `${name}: cuántas` });
// The summary's line of this step.
const line = (page: Page) =>
  page
    .locator("dl > div")
    .filter({ hasText: "Pertenencias" })
    .getByRole("definition");
// The step once its scripts run: a counted item's buttons are theirs, there before its chip is chosen.
const running = (page: Page) =>
  page.locator('button[aria-label="Llanta de repuesto: una más"]');

test("things added from the chips and in the person's own words, changed and taken out, on a phone; the summary shows them", async ({
  browser,
}) => {
  const t = await team("cosas");
  const d = await draftPast5(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id, 6));
  await expect(
    page.getByRole("heading", { level: 2, name: "Pertenencias" }),
  ).toBeVisible();
  await expect(page.getByText("Paso 6 de 8").first()).toBeVisible();
  await expect(item(page, "Gata")).toBeVisible();
  await expect(running(page)).toBeAttached();
  // One tap each.
  await chip(page, "Gata").click();
  await chip(page, "Documentos").click();
  await expect(item(page, "Gata")).toBeChecked();
  // How many, where it makes sense: one at first, its buttons from 1 to 9.
  await expect(count(page, "Llanta de repuesto")).toBeHidden();
  await chip(page, "Llanta de repuesto").click();
  await expect(count(page, "Llanta de repuesto")).toHaveValue("1");
  const more = page.getByRole("button", {
    name: "Llanta de repuesto: una más",
  });
  const less = page.getByRole("button", {
    name: "Llanta de repuesto: una menos",
  });
  await expect(less).toBeDisabled();
  await more.click();
  await more.click();
  await expect(count(page, "Llanta de repuesto")).toHaveValue("3");
  await less.click();
  await expect(count(page, "Llanta de repuesto")).toHaveValue("2");
  // «Otro» opens its words, with the cursor in them.
  const words = page.getByRole("textbox", { name: "¿Qué más deja?" });
  await expect(words).toBeHidden();
  await chip(page, "Otro").click();
  await expect(words).toBeFocused();
  await words.fill("Lentes de sol");
  await page
    .getByRole("textbox", { name: /^Nota/ })
    .fill("La gata va en la cajuela");
  await next(page);
  await expect(page).toHaveURL(STEP_7);
  await withoutPhotos(page);
  await expect(line(page).getByRole("listitem")).toHaveText([
    "Llanta de repuesto (2)",
    "Gata",
    "Documentos",
    "Lentes de sol",
  ]);
  await expect(line(page)).toContainText("Nota: La gata va en la cajuela");
  expect(await saved(d.id)).toMatchObject({
    step: 7,
    belongings: [
      { item: "spare_tire", qty: 2 },
      { item: "jack" },
      { item: "documents" },
      { item: "other", text: "Lentes de sol" },
    ],
    belongings_note: "La gata va en la cajuela",
    updated_by: t.reception.id,
  });

  // Opened again as saved; changed and taken out.
  await page.goto(stepUrl(d.id, 6));
  await expect(running(page)).toBeAttached();
  await expect(item(page, "Gata")).toBeChecked();
  await expect(count(page, "Llanta de repuesto")).toHaveValue("2");
  await expect(words).toHaveValue("Lentes de sol");
  await chip(page, "Gata").click();
  await chip(page, "Llanta de repuesto").click();
  await words.fill("Un paraguas negro");
  await page.getByRole("textbox", { name: /^Nota/ }).fill("");
  await next(page);
  await expect(page).toHaveURL(STEP_7);
  await withoutPhotos(page);
  await expect(line(page).getByRole("listitem")).toHaveText([
    "Documentos",
    "Un paraguas negro",
  ]);
  expect(await saved(d.id)).toMatchObject({
    belongings: [
      { item: "documents" },
      { item: "other", text: "Un paraguas negro" },
    ],
    belongings_note: null,
  });
});

test("the step is required: «Seguir» with nothing chosen is the step's own message, the tiles and «No deja nada» marked (F2-I2); «No deja nada» and the things hold each other, by tap and by keyboard", async ({
  browser,
}) => {
  const t = await team("nada");
  const d = await draftPast5(t);
  const page = await as(browser, t.admin);
  const none = item(page, "No deja nada");
  const held = "Desmarque «No deja nada» para marcar lo que deja.";

  // Nothing chosen: refused as the step's own rule, and nothing is recorded (R8, F2-H3, F2-I2).
  const nothing = "Marque al menos una pertenencia, o marque «No deja nada».";
  await page.goto(stepUrl(d.id, 6));
  await expect(running(page)).toBeAttached();
  await next(page);
  await stepRefused(page, nothing, "No deja nada");
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=6$`));
  expect(await saved(d.id)).toMatchObject({ step: 5, belongings: null });

  // One tap records that nothing is left, and settles the message.
  await chip(page, "No deja nada").click();
  await expect(none).toBeChecked();
  await stepSettled(page, nothing);
  // Checked, it holds the chips: a tap or Space chooses nothing, and each says why.
  await expect(page.getByText(held)).toBeVisible();
  await expect(item(page, "Herramientas")).toBeDisabled();
  await expect(item(page, "Herramientas")).toHaveAccessibleDescription(held);
  await chip(page, "Herramientas").click({ force: true });
  await expect(item(page, "Herramientas")).not.toBeChecked();
  await item(page, "Otro").focus();
  await page.keyboard.press("Space");
  await expect(item(page, "Otro")).not.toBeChecked();
  await expect(
    page.getByRole("textbox", { name: "¿Qué más deja?" }),
  ).toBeHidden();
  await next(page);
  await expect(page).toHaveURL(STEP_7);
  await withoutPhotos(page);
  await expect(line(page)).toHaveText("No deja nada");
  expect((await saved(d.id)).belongings).toEqual([]);

  // Taken off, the chips are free; a thing chosen holds it while things are chosen.
  await page.goto(stepUrl(d.id, 6));
  await expect(running(page)).toBeAttached();
  await expect(none).toBeChecked();
  await chip(page, "No deja nada").click();
  await expect(none).not.toBeChecked();
  await expect(page.getByText(held)).toBeHidden();
  await expect(item(page, "Herramientas")).toBeEnabled();
  await chip(page, "Herramientas").click();
  await expect(none).not.toBeChecked();
  await expect(none).toBeDisabled();
  await expect(none).toHaveAccessibleDescription(
    "Para elegirlo, quite primero lo marcado.",
  );
  // Off, not gone: a tap on it changes nothing.
  await chip(page, "No deja nada").click({ force: true });
  await expect(none).not.toBeChecked();
  await expect(item(page, "Herramientas")).toBeChecked();
  await chip(page, "Herramientas").click();
  await expect(none).toBeEnabled();
  await chip(page, "No deja nada").click();
  await expect(none).toBeChecked();
  // Off again, «Otro» holds it before its words, as the page without scripts shows it.
  await chip(page, "No deja nada").click();
  await chip(page, "Otro").click();
  await expect(none).not.toBeChecked();
  await expect(none).toBeDisabled();
  // Its words left empty, they are what «Seguir» asks for, at their field.
  const words = page.getByRole("textbox", { name: "¿Qué más deja?" });
  await next(page);
  await expect(words).toHaveAccessibleDescription(
    "Escriba qué más deja, o quite «Otro».",
  );
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=6$`));
  // Beside another item too: never dropped without a word (F2-I).
  await chip(page, "Herramientas").click();
  await next(page);
  await expect(words).toHaveAccessibleDescription(
    "Escriba qué más deja, o quite «Otro».",
  );
  expect((await saved(d.id)).belongings).toEqual([]);
  await words.fill("Casco");
  await next(page);
  await expect(page).toHaveURL(STEP_7);
  expect((await saved(d.id)).belongings).toEqual([
    { item: "tools" },
    { item: "other", text: "Casco" },
  ]);
});

test("by keyboard on a computer: each chip a checkbox, the count typed, and Enter goes on", async ({
  browser,
}) => {
  const t = await team("teclas");
  const d = await draftPast5(t);
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id, 6));
  await expect(running(page)).toBeAttached();

  await item(page, "Llanta de repuesto").focus();
  await page.keyboard.press("Space");
  await expect(item(page, "Llanta de repuesto")).toBeChecked();
  // Its count comes next: the buttons, and the number between them, typed over.
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Llanta de repuesto: una menos" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(count(page, "Llanta de repuesto")).toBeFocused();
  await page.keyboard.type("4");
  await expect(count(page, "Llanta de repuesto")).toHaveValue("4");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(count(page, "Llanta de repuesto")).toHaveValue("5");
  // On to the next chips, in the order they read.
  await page.keyboard.press("Tab");
  await expect(item(page, "Gata")).toBeFocused();
  await page.keyboard.press("Space");
  await item(page, "Otro").focus();
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("textbox", { name: "¿Qué más deja?" }),
  ).toBeFocused();
  await page.keyboard.type("Silla de ruedas");
  // Enter in a field of the step is «Seguir».
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(STEP_7);
  expect((await saved(d.id)).belongings).toEqual([
    { item: "spare_tire", qty: 5 },
    { item: "jack" },
    { item: "other", text: "Silla de ruedas" },
  ]);
});

test("without scripts the same chips and fields; a problem at its field; a save that meets another's, the choice", async ({
  page,
}) => {
  const t = await team("sinscripts6");
  const d = await draftPast5(t);
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(stepUrl(d.id, 6));
  const none = item(page, "No deja nada");

  // The count is a field of its own once its chip is chosen; no buttons without scripts.
  await chip(page, "Silla de bebé").click();
  await expect(count(page, "Silla de bebé")).toBeVisible();
  await expect(page.getByRole("button", { name: /una más$/ })).toHaveCount(0);
  await count(page, "Silla de bebé").fill("0");
  await next(page);
  await expect(page).toHaveURL(/&paso=6&respuesta=[\w-]+$/);
  await expect(count(page, "Silla de bebé")).toHaveAccessibleDescription(
    "Escriba cuántas, de 1 a 9.",
  );
  expect((await saved(d.id)).belongings).toBeNull();
  // Back as sent (docs/forms.md).
  await expect(item(page, "Silla de bebé")).toBeChecked();
  await expect(count(page, "Silla de bebé")).toHaveValue("0");

  // Things together with «No deja nada»: the step's message at the top of the page, nothing saved.
  await count(page, "Silla de bebé").fill("2");
  await chip(page, "No deja nada").click();
  await next(page);
  await stepRefused(
    page,
    "Hay pertenencias marcadas. Quítelas, o desmarque «No deja nada».",
    "No deja nada",
  );
  expect((await saved(d.id)).belongings).toBeNull();
  await expect(none).toBeChecked();
  await expect(count(page, "Silla de bebé")).toHaveValue("2");

  // «Otro» without its words beside another item: refused at its field (F2-I).
  await chip(page, "No deja nada").click();
  await chip(page, "Otro").click();
  await next(page);
  const words = page.getByRole("textbox", { name: "¿Qué más deja?" });
  await expect(words).toHaveAccessibleDescription(
    "Escriba qué más deja, o quite «Otro».",
  );
  expect((await saved(d.id)).belongings).toBeNull();

  // The things, the person's own words and the note, saved; the summary says them.
  await expect(item(page, "Otro")).toBeChecked();
  await words.fill("Coche de bebé");
  await page.getByRole("textbox", { name: /^Nota/ }).fill("Todo atrás");
  await next(page);
  await expect(page).toHaveURL(STEP_7);
  await withoutPhotos(page);
  await expect(line(page).getByRole("listitem")).toHaveText([
    "Silla de bebé (2)",
    "Coche de bebé",
  ]);
  const mine = [
    { item: "child_seat", qty: 2 },
    { item: "other", text: "Coche de bebé" },
  ];
  expect(await saved(d.id)).toMatchObject({
    belongings: mine,
    belongings_note: "Todo atrás",
  });

  // The page left open while the owner saves the step: the choice, both versions in words.
  await page.goto(stepUrl(d.id, 6));
  await expect(item(page, "Silla de bebé")).toBeChecked();
  await chip(page, "Herramientas").click();
  await written(
    t.owner,
    "UPDATE receptions SET belongings = $2::jsonb WHERE id = $1 RETURNING id",
    [d.id, JSON.stringify([{ item: "radio" }])],
  );
  await next(page);
  await expect(page).toHaveURL(/&paso=6&conflicto=1$/);
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: `${t.owner.name} guardó este paso antes que usted`,
    }),
  ).toBeVisible();
  const both = page
    .getByRole("definition")
    .filter({ hasText: "Radio o pantalla" });
  await expect(both).toContainText("Herramientas");
  await expect(both).toContainText("Silla de bebé (2)");
  await expect(both).toContainText("Coche de bebé");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page).toHaveURL(/&paso=6&aviso=recepcion-lo-suyo$/);
  expect(await saved(d.id)).toMatchObject({
    belongings: [
      { item: "tools" },
      { item: "child_seat", qty: 2 },
      { item: "other", text: "Coche de bebé" },
    ],
    belongings_note: "Todo atrás",
    updated_by: t.reception.id,
  });
  const { rows } = await db.query(
    "SELECT actor_id, detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
    [d.vehicle],
  );
  expect(rows).toEqual([{ actor_id: t.reception.id, detail: "belongings" }]);
});

test("owner, admin and reception record belongings; a mechanic does not open the step; the step waits for the damages'", async ({
  browser,
}) => {
  const t = await team("roles6");
  const d = await draftPast5(t);
  const things = {
    owner: "Gata",
    admin: "Herramientas",
    reception: "Documentos",
  } as const;
  for (const role of ["owner", "admin", "reception"] as const) {
    const page = await as(browser, t[role]);
    await page.goto(stepUrl(d.id, 6));
    await expect(running(page)).toBeAttached();
    await chip(page, things[role]).click();
    await next(page);
    await expect(page).toHaveURL(STEP_7);
    expect((await saved(d.id)).updated_by).toBe(t[role].id);
  }
  expect((await saved(d.id)).belongings).toEqual([
    { item: "jack" },
    { item: "tools" },
    { item: "documents" },
  ]);

  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto(stepUrl(d.id, 6));
  await expect(
    mechanic.getByText("Recibir es para Dueño, Administración y Recepción"),
  ).toBeVisible();
  await expect(mechanic.getByRole("checkbox")).toHaveCount(0);
  await expect(mechanic.getByText("Gata")).toHaveCount(0);

  // A draft that has not recorded its damages opens step 6's address on step 5.
  const early = await draft(t);
  const owner = await as(browser, t.owner);
  await owner.goto(stepUrl(early.id, 6));
  await expect(owner).toHaveURL((url) => url.searchParams.get("paso") === "5");
  await expect(
    owner.getByRole("heading", { level: 2, name: "Daños visibles" }),
  ).toBeVisible();
});
