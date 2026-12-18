import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { DRAWINGS, zoneLabel } from "../../src/lib/damage";
import { signIn } from "../support/auth";
import {
  arranged,
  drawn,
  marked,
  next,
  running,
  STEP_6,
  stepUrl,
  tap,
  toReceiving,
  zoneButton,
  type Person,
} from "../support/damages";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Step 5, «Daños visibles» (F2-G, F2-G2; docs/f2.md, R8): each drawing, the step's rules, a thumb's room, the keyboard, no scripts, each role.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const REQUIRED = "Marque al menos un daño, o marque «Sin daños visibles».";
const HELD = "Desmarque «Sin daños visibles» para marcar daños.";
// «Sin daños visibles» is a checkbox (F2-H3): its label takes a tap anywhere on its words.
const noneBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Sin daños visibles" });
const noneChip = (page: Page) =>
  page.locator("label").filter({ hasText: /^Sin daños visibles$/ });
// A thumb's room on a 360 px phone, in CSS px.
const THUMB = 48;
// A class of its own, not another's variant of it (active:fill-…).
const filled = (fill: string) => new RegExp(`(^|\\s)${fill}(\\s|$)`);
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft, saved } = arranged(db);

const PHONE = { width: 390, height: 844 };
// Each person in a context of their own: one a test opens closes after it (tests/support/test.ts), a group's after the group.
async function as(browser: Browser, who: Person, viewport = PHONE) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}

// Each drawing's vehicle type, and two of its own zones.
const DRAWN = [
  ["automobile", "car", "trunk", "left_front_door"],
  ["suv", "suv", "tailgate", "right_mirror"],
  ["van", "van", "roof", "left_rear_door"],
  ["pickup", "pickup", "bed", "left_bed_side"],
  ["heavy_truck", "truck", "cargo", "right_cargo_side"],
  ["tractor_unit", "tractor", "chassis", "left_front_fender"],
  ["bus", "bus", "rear_glass", "left_middle_side"],
  ["motorcycle", "motorcycle", "tank", "exhaust"],
  ["quad", "quad", "seat", "left_front_wheel"],
  ["special_equipment", "other", "top", "right_side"],
] as const;

// One test per drawing, the team and its sign-in shared: a hang fails within its own two minutes, with its trace.
test.describe.serial("each type's drawing, on a phone", () => {
  let t: Awaited<ReturnType<typeof team>>;
  let signedIn: Page;
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    t = await team("dibujos");
    signedIn = await as(browser, t.reception);
  });
  // A page of its own each: the last one still catches up live on the next draft as it opens, and WebKit takes that for a navigation (F2-H3).
  test.beforeEach(async () => {
    page = await signedIn.context().newPage();
  });
  test.afterEach(() => page?.close());
  test.afterAll(() => signedIn?.context().close());
  for (const [type, drawing, a, b] of DRAWN)
    test(`a damage marked, changed and removed on the ${drawing} drawing, and the summary shows it`, async () => {
      const d = await draft(t, type);
      await page.goto(stepUrl(d.id));
      await expect(
        page.getByRole("heading", { level: 2, name: "Daños visibles" }),
      ).toBeVisible();
      await expect(running(page)).toBeVisible();
      // Every zone of this drawing, and no other, is a button with its name.
      for (const zone of DRAWINGS[drawing]) {
        await expect(zoneButton(page, zone)).toHaveCount(1);
        await expect(drawn(page, zone)).toBeVisible();
      }
      await expect(page.locator("svg [data-marked]")).toHaveCount(0);

      // A tap on the zone, its kind, a note.
      await tap(page, a);
      const sheet = page.getByRole("dialog", { name: zoneLabel(a) });
      await sheet.getByRole("button", { name: "Golpe" }).click();
      await sheet.getByRole("textbox", { name: /^Nota/ }).fill("Abajo, viejo");
      await sheet.getByRole("button", { name: "Listo" }).click();
      await expect(sheet).toBeHidden();
      await tap(page, b);
      const other = page.getByRole("dialog", { name: zoneLabel(b) });
      await other.getByRole("button", { name: "Quebrado" }).click();
      await other.getByRole("button", { name: "Listo" }).click();
      await expect(marked(page).getByRole("listitem")).toHaveCount(2);
      for (const zone of [a, b])
        await expect(drawn(page, zone)).toHaveAttribute("data-marked", "");
      await expect(zoneButton(page, a)).toHaveAccessibleName(
        `${zoneLabel(a)}: golpe`,
      );

      // Changed from the list: another kind, the note kept.
      await marked(page)
        .getByRole("button", { name: `Cambiar ${zoneLabel(a)}: golpe` })
        .click();
      await expect(
        sheet.getByRole("button", { name: "Golpe" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(sheet.getByRole("textbox", { name: /^Nota/ })).toHaveValue(
        "Abajo, viejo",
      );
      await sheet.getByRole("button", { name: "Rayón" }).click();
      await sheet.getByRole("button", { name: "Listo" }).click();
      // Removed from the list.
      await marked(page)
        .getByRole("button", { name: `Quitar: ${zoneLabel(b)}` })
        .click();
      await expect(marked(page).getByRole("listitem")).toHaveText([
        new RegExp(`${zoneLabel(a)}\\s*Rayón · Abajo, viejo`),
      ]);
      await expect(drawn(page, b)).not.toHaveAttribute("data-marked");

      await toReceiving(page);
      const line = page
        .getByRole("definition")
        .filter({ hasText: `${zoneLabel(a)}: rayón` });
      await expect(line).toContainText("Abajo, viejo");
      await expect(drawn(line, a)).toHaveAttribute("data-marked", "");
      // The summary's numbers at E's smallest size at least (F2-H3).
      const sizes = await line
        .locator("[data-number]")
        .evaluateAll((ns) =>
          ns.map((n) => parseFloat(getComputedStyle(n).fontSize)),
        );
      expect(sizes).toHaveLength(1);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(13);
      expect(await saved(d.id)).toMatchObject({
        step: 6,
        damage_drawing: drawing,
        damages: [{ zone: a, kind: "scratch", note: "Abajo, viejo" }],
      });
    });
});

test("«Sin daños visibles» in one tap, never with marks, each holding the other by tap and by keyboard; a type changed since says what it left out", async ({
  browser,
}) => {
  const t = await team("regla");
  const d = await draft(t);
  const page = await as(browser, t.admin);
  const none = noneBox(page);
  const hood = page.getByRole("dialog", { name: "Capó" });
  // The summary's line of this step.
  const line = page
    .locator("dl > div")
    .filter({ hasText: "Daños visibles" })
    .getByRole("definition");

  // One tap records that it has none.
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  await expect(marked(page)).toContainText("Ninguno todavía.");
  await noneChip(page).click();
  await expect(none).toBeChecked();
  await expect(marked(page)).toContainText("Ninguno: sin daños visibles.");
  // Checked, it holds the drawing (F2-H3): a tap marks nothing, and each part says why to the keyboard and a screen reader.
  await expect(page.getByText(HELD)).toBeVisible();
  await tap(page, "hood");
  await expect(hood).toHaveCount(0);
  await expect(zoneButton(page, "trunk")).toBeDisabled();
  await expect(zoneButton(page, "trunk")).toHaveAccessibleDescription(HELD);
  await zoneButton(page, "trunk").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(marked(page).getByRole("listitem")).toHaveCount(0);
  await expect(none).toBeChecked();
  await toReceiving(page);
  await expect(line).toHaveText("Sin daños visibles");
  expect(await saved(d.id)).toMatchObject({
    step: 6,
    damage_drawing: "car",
    damages: [],
  });

  // Taken off, the drawing marks again; a mark holds it while marks exist.
  await page.goto(stepUrl(d.id));
  await expect(none).toBeChecked();
  await noneChip(page).click();
  await expect(none).not.toBeChecked();
  await expect(page.getByText(HELD)).toHaveCount(0);
  await expect(zoneButton(page, "trunk")).toBeEnabled();
  await tap(page, "hood");
  await hood.getByRole("button", { name: "Golpe" }).click();
  await hood.getByRole("button", { name: "Listo" }).click();
  await expect(none).not.toBeChecked();
  await expect(none).toBeDisabled();
  await expect(none).toHaveAccessibleDescription(
    "Para elegirlo, quite primero el daño marcado.",
  );
  // Off, not gone: a tap on it, or Space from the keyboard, changes nothing.
  await noneChip(page).click({ force: true });
  await expect(none).not.toBeChecked();
  await none.focus();
  await page.keyboard.press("Space");
  await expect(none).not.toBeChecked();
  await expect(marked(page).getByRole("listitem")).toHaveCount(1);
  // «Quitar», in the zone's own editor.
  await tap(page, "hood");
  await hood.getByRole("button", { name: "Quitar" }).click();
  await hood.getByRole("button", { name: "Listo" }).click();
  await expect(marked(page)).toContainText("Ninguno todavía.");
  await expect(none).toBeEnabled();

  // Two marks saved, then the vehicle becomes a pickup, which has no trunk.
  for (const [zone, kind] of [
    ["hood", "Rayón"],
    ["trunk", "Golpe"],
  ] as const) {
    await tap(page, zone);
    const sheet = page.getByRole("dialog", { name: zoneLabel(zone) });
    await sheet.getByRole("button", { name: kind }).click();
    await sheet.getByRole("button", { name: "Listo" }).click();
  }
  await toReceiving(page);
  await written(
    t.owner,
    "UPDATE vehicles SET type = 'pickup' WHERE id = $1 RETURNING id",
    [d.vehicle],
  );
  await page.reload();
  await expect(
    page.getByText("Revise los daños: el tipo del vehículo cambió"),
  ).toBeVisible();
  await page.goto(stepUrl(d.id));
  await expect(page.getByText("El tipo del vehículo cambió")).toBeVisible();
  await expect(marked(page).getByRole("listitem")).toHaveText([/Capó\s*Rayón/]);
  await expect(zoneButton(page, "bed")).toHaveCount(1);
  await expect(zoneButton(page, "trunk")).toHaveCount(0);
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "pickup",
    damages: [{ zone: "hood", kind: "scratch" }],
  });
});

test("the step is required: «Seguir» with nothing marked stays, said at «Sin daños visibles»; a mark or that choice settles it; the same without scripts", async ({
  browser,
}) => {
  const t = await team("obligatorio");
  const d = await draft(t);
  const page = await as(browser, t.reception);
  const none = noneBox(page);
  const hood = page.getByRole("dialog", { name: "Capó" });
  const here = new RegExp(`recepcion=${d.id}&paso=5$`);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  await expect(none).toHaveAccessibleDescription("");

  // Nothing marked, nothing chosen: refused at the choice that settles it, with no toast, and nothing saved.
  await next(page);
  await expect(none).toHaveAccessibleDescription(REQUIRED);
  await expect(page.locator("#noDamage-error")).toBeVisible();
  await expect(page).toHaveURL(here);
  await expect(toast(page, "alert", /./)).toHaveCount(0);
  expect(await saved(d.id)).toMatchObject({ step: 4, damages: null });

  // A mark makes it go.
  await tap(page, "hood");
  await hood.getByRole("button", { name: "Golpe" }).click();
  await hood.getByRole("button", { name: "Listo" }).click();
  await expect(marked(page).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText(REQUIRED)).toHaveCount(0);
  // Unmarked, the step has nothing again: refused again.
  await marked(page).getByRole("button", { name: "Quitar: Capó" }).click();
  await expect(marked(page)).toContainText("Ninguno todavía.");
  await expect(none).toHaveAccessibleDescription("");
  await next(page);
  await expect(none).toHaveAccessibleDescription(REQUIRED);
  await expect(page).toHaveURL(here);
  await expect(toast(page, "alert", /./)).toHaveCount(0);
  expect(await saved(d.id)).toMatchObject({ step: 4, damages: null });

  // «Sin daños visibles» makes it go too, and the step is saved: step 6 is next.
  await noneChip(page).click();
  await expect(none).toBeChecked();
  await expect(none).toHaveAccessibleDescription("");
  await expect(page.getByText(REQUIRED)).toHaveCount(0);
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect(await saved(d.id)).toMatchObject({ step: 5, damages: [] });
  // The summary waits for step 6: its address leads back there.
  await page.goto(`/app/recibir?recepcion=${d.id}&paso=8`);
  await expect(page).toHaveURL(STEP_6);

  // Without scripts, another draft: the same words at the checkbox, after the refused send.
  const e = await draft(t);
  const plain = await page.context().newPage();
  await plain.route(NO_SCRIPTS, (r) => r.abort());
  await plain.goto(stepUrl(e.id));
  const box = plain.getByRole("checkbox", { name: "Sin daños visibles" });
  await expect(box).toHaveAccessibleDescription("");
  await next(plain);
  await expect(plain).toHaveURL(/&paso=5&respuesta=[\w-]+$/);
  await expect(box).toHaveAccessibleDescription(REQUIRED);
  await expect(box).not.toBeChecked();
  expect(await saved(e.id)).toMatchObject({ step: 4, damages: null });
  await plain.getByText("Sin daños visibles", { exact: true }).click();
  await expect(box).toBeChecked();
  await next(plain);
  await expect(plain).toHaveURL(STEP_6);
  expect(await saved(e.id)).toMatchObject({ step: 5, damages: [] });
});

test.describe.serial("a 360 px phone", () => {
  let t: Awaited<ReturnType<typeof team>>;
  let signedIn: Page;
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    t = await team("pulgar");
    signedIn = await as(browser, t.reception, { width: 360, height: 780 });
  });
  // A page of its own each, as above.
  test.beforeEach(async () => {
    page = await signedIn.context().newPage();
  });
  test.afterEach(() => page?.close());
  test.afterAll(() => signedIn?.context().close());
  for (const [type, drawing] of DRAWN)
    test(`the ${drawing} drawing takes the screen's whole width, and every zone has a thumb's room`, async () => {
      const d = await draft(t, type);
      await page.goto(stepUrl(d.id));
      await expect(running(page)).toBeVisible();
      const box = await page.locator("[data-drawing]").boundingBox();
      expect(Math.abs(box!.width - 360)).toBeLessThanOrEqual(0.5);
      // As tests/e2e/vehicle-drawing.spec.ts measures it: one target, a shape or its halo, not the span of a zone's shapes.
      const seen = await page.locator("[data-drawing] svg").evaluate(
        (svg, zones) =>
          zones.map((zone) => {
            const targets = [
              ...svg.querySelectorAll(`[data-zone="${zone}"]`),
            ].map((el) => {
              const box = el.getBoundingClientRect();
              return Math.floor(Math.min(box.width, box.height));
            });
            return { zone, target: Math.max(...targets) };
          }),
        [...DRAWINGS[drawing]],
      );
      expect(seen).toHaveLength(DRAWINGS[drawing].length);
      expect(seen.filter((z) => z.target < THUMB)).toEqual([]);
    });
});

test("with a mouse on a computer, a small part's hit area tints the part's own shapes, and leaving the drawing takes the tint away", async ({
  browser,
}) => {
  const t = await team("raton");
  const d = await draft(t);
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const hit = page.locator('svg path[data-hit][data-zone="left_mirror"]');
  const shapes = page.locator(
    'svg path[data-zone="left_mirror"]:not([data-hit])',
  );
  const count = await shapes.count();
  expect(count).toBeGreaterThan(1);
  const all = (fill: string) => Array<RegExp>(count).fill(filled(fill));
  await expect(shapes).toHaveClass(all("fill-surface-raised"));

  // The mirror's room for a thumb, not the mirror: every view's mirror is tinted, and no other zone.
  await hit.hover();
  await expect(shapes).toHaveClass(all("fill-surface-sunken"));
  await expect(drawn(page, "hood")).toHaveClass(filled("fill-surface-raised"));
  // Off the drawing, on the step's title.
  await page.getByRole("heading", { level: 2, name: "Daños visibles" }).hover();
  await expect(shapes).toHaveClass(all("fill-surface-raised"));
  await expect(page.locator("svg [data-marked]")).toHaveCount(0);
});

test("by keyboard on a computer: each zone a button in the drawing's order, its editor beside the drawing", async ({
  browser,
}) => {
  const t = await team("teclado");
  const d = await draft(t);
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();

  // The zone the keyboard is on is named under the drawing, which shows it (a key first: a tap's focus draws nothing).
  await page.keyboard.press("Tab");
  await zoneButton(page, "hood").focus();
  await expect(page.locator("[data-zone-focused]")).toHaveText("Capó");
  await page.keyboard.press("Enter");
  // No sheet here: the kinds beside the drawing, with the focus.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const kinds = page.getByRole("group", { name: "Tipo de daño" });
  await expect(kinds.getByRole("button", { name: "Rayón" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(kinds.getByRole("button", { name: "Golpe" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Past the other two kinds, the note.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: /^Nota/ })).toBeFocused();
  await page.keyboard.type("Hundido al centro");
  // Enter in the note is «Listo», never «Seguir»: the step stays, and the focus goes back to the zone.
  await page.keyboard.press("Enter");
  await expect(kinds).toHaveCount(0);
  await expect(zoneButton(page, "hood")).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó: golpe");
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=5$`));
  expect((await saved(d.id)).damages).toBeNull();

  // Opened again on its kind; «Quitar» takes the mark and leaves the focus on the first kind.
  await page.keyboard.press("Enter");
  await expect(kinds.getByRole("button", { name: "Golpe" })).toBeFocused();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  const remove = page.getByRole("button", { name: "Quitar", exact: true });
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(remove).toHaveCount(0);
  await expect(kinds.getByRole("button", { name: "Rayón" })).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó");
  await page.keyboard.press("Space");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  await page.keyboard.type("Largo, del lado del chofer");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Tab");
  // «Listo» gives the focus back to the zone, now named with its kind; Tab goes on in the drawing's order.
  await page.keyboard.press("Enter");
  await expect(zoneButton(page, "hood")).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó: rayón");
  await page.keyboard.press("Tab");
  await expect(zoneButton(page, "windshield")).toBeFocused();
  await expect(page.locator("[data-zone-focused]")).toHaveText("Parabrisas");

  // A second mark, removed from the list: its row goes, and the focus lands on its zone.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  const gone = marked(page).getByRole("button", { name: "Quitar: Parabrisas" });
  await gone.focus();
  await page.keyboard.press("Enter");
  await expect(gone).toHaveCount(0);
  await expect(zoneButton(page, "windshield")).toBeFocused();
  // «Sin daños visibles» waits while a mark exists, and the keyboard still reaches it to hear why.
  const none = noneBox(page);
  await none.focus();
  await expect(none).toBeFocused();
  await expect(none).toHaveAttribute("aria-disabled", "true");

  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect(await saved(d.id)).toMatchObject({
    damages: [
      { zone: "hood", kind: "scratch", note: "Largo, del lado del chofer" },
    ],
  });
});

test("on a computer, the editor open beside the drawing closes once «Sin daños visibles» is checked: no kind is chosen under it", async ({
  browser,
}) => {
  const t = await team("panel");
  const d = await draft(t);
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const kinds = page.getByRole("group", { name: "Tipo de daño" });
  await tap(page, "hood");
  await expect(kinds).toBeVisible();
  // Nothing marked yet, so the checkbox is free: checked, it takes the editor away.
  await noneChip(page).click();
  await expect(noneBox(page)).toBeChecked();
  await expect(kinds).toHaveCount(0);
  await expect(
    page.getByText("Al tocar una parte, aquí elige qué daño tiene."),
  ).toBeVisible();
  // Off again, the editor stays closed until a part is tapped.
  await noneChip(page).click();
  await expect(noneBox(page)).not.toBeChecked();
  await expect(kinds).toHaveCount(0);
  await next(page);
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó");
  expect((await saved(d.id)).damages).toBeNull();
});

test("a step left open while the vehicle's type changes: its save is refused, said, and the drawing is the new type's", async ({
  browser,
}) => {
  const t = await team("tipo");
  const d = await draft(t);
  const page = await as(browser, t.reception);
  // This screen hears nothing: a page that joins late fetches again, and the drawing would follow (damages-live.spec.ts).
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // On another screen the car becomes a pickup: this page still shows the car's drawing.
  await written(
    t.owner,
    "UPDATE vehicles SET type = 'pickup' WHERE id = $1 RETURNING id",
    [d.vehicle],
  );
  for (const [zone, kind] of [
    ["hood", "Golpe"],
    ["trunk", "Rayón"],
  ] as const) {
    await tap(page, zone);
    const sheet = page.getByRole("dialog", { name: zoneLabel(zone) });
    await sheet.getByRole("button", { name: kind }).click();
    await sheet.getByRole("button", { name: "Listo" }).click();
  }
  await next(page);
  await expect(
    toast(
      page,
      "alert",
      "El tipo del vehículo cambió, y su dibujo es otro. Revise los daños y guarde de nuevo.",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=5$`));
  expect((await saved(d.id)).damages).toBeNull();
  // The pickup's drawing, with the mark both have; the trunk's has no place on it.
  await expect(zoneButton(page, "bed")).toHaveCount(1);
  await expect(zoneButton(page, "trunk")).toHaveCount(0);
  await expect(marked(page).getByRole("listitem")).toHaveText([/Capó\s*Golpe/]);
  await expect(page.getByText("El dibujo es otro ahora")).toBeVisible();
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "pickup",
    damages: [{ zone: "hood", kind: "dent" }],
  });
});

test("without scripts the step is a list of zones, each with its kind and its note; a problem at its field; a save that meets another's, the choice", async ({
  page,
}) => {
  const t = await team("sinscripts");
  const d = await draft(t, "pickup");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(stepUrl(d.id));
  const kind = (zone: string) =>
    page.getByRole("combobox", { name: `${zone}: daño`, exact: true });
  const note = (zone: string) =>
    page.getByRole("textbox", { name: `${zone}: nota`, exact: true });
  const none = page.getByRole("checkbox", { name: "Sin daños visibles" });

  // No drawing: the pickup's zones, by name.
  await expect(page.locator("svg [data-zone]")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: /: daño$/ })).toHaveCount(
    DRAWINGS.pickup.length,
  );
  await expect(kind("Maletero")).toHaveCount(0);

  // A note without its kind: said at the kind, nothing saved, the note back as sent (docs/forms.md).
  await note("Cajón").fill("Rayado por dentro");
  await next(page);
  await expect(page).toHaveURL(/&paso=5&respuesta=[\w-]+$/);
  await expect(kind("Cajón")).toHaveAccessibleDescription(
    "Elija qué daño tiene esta parte, o borre la nota.",
  );
  await expect(note("Cajón")).toHaveValue("Rayado por dentro");
  expect((await saved(d.id)).damages).toBeNull();

  // Marks together with «Sin daños visibles»: said at the checkbox, both back as sent.
  await kind("Cajón").selectOption("Rayón");
  await page.getByText("Sin daños visibles", { exact: true }).click();
  await expect(none).toBeChecked();
  await next(page);
  await expect(none).toHaveAccessibleDescription(
    "Hay daños marcados. Quítelos, o desmarque «Sin daños visibles».",
  );
  await expect(none).toBeChecked();
  await expect(kind("Cajón")).toHaveValue("scratch");
  expect((await saved(d.id)).damages).toBeNull();

  // «Sin daños visibles» unchecked: the kind and its note, saved; the summary says them.
  await page.getByText("Sin daños visibles", { exact: true }).click();
  await expect(none).not.toBeChecked();
  await toReceiving(page);
  await expect(
    page.getByRole("definition").filter({ hasText: "Cajón: rayón" }),
  ).toContainText("Rayado por dentro");
  const mine = [{ zone: "bed", kind: "scratch", note: "Rayado por dentro" }];
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "pickup",
    damages: mine,
  });

  // The page left open while the owner saves the step: the choice, both versions in words.
  await page.goto(stepUrl(d.id));
  await expect(kind("Cajón")).toHaveValue("scratch");
  await kind("Compuerta").selectOption("Golpe");
  await written(
    t.owner,
    "UPDATE receptions SET damages = $2::jsonb WHERE id = $1 RETURNING id",
    [d.id, JSON.stringify([{ zone: "roof", kind: "broken" }])],
  );
  await next(page);
  await expect(page).toHaveURL(/&paso=5&conflicto=1$/);
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: `${t.owner.name} guardó este paso antes que usted`,
    }),
  ).toBeVisible();
  const both = page
    .getByRole("definition")
    .filter({ hasText: "Techo: quebrado" });
  await expect(both).toContainText("Cajón: rayón (Rayado por dentro)");
  await expect(both).toContainText("Compuerta: golpe");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page).toHaveURL(/&paso=5&aviso=recepcion-lo-suyo$/);
  expect(await saved(d.id)).toMatchObject({
    damages: [...mine, { zone: "tailgate", kind: "dent" }],
    updated_by: t.reception.id,
  });
  const { rows } = await db.query(
    "SELECT actor_id, detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
    [d.vehicle],
  );
  expect(rows).toEqual([{ actor_id: t.reception.id, detail: "damages" }]);
});

test("owner, admin and reception mark damages; a mechanic does not open the step", async ({
  browser,
}) => {
  const t = await team("roles");
  const d = await draft(t);
  const zones = { owner: "hood", admin: "roof", reception: "trunk" } as const;
  for (const role of ["owner", "admin", "reception"] as const) {
    const page = await as(browser, t[role]);
    await page.goto(stepUrl(d.id));
    await tap(page, zones[role]);
    const sheet = page.getByRole("dialog", { name: zoneLabel(zones[role]) });
    await sheet.getByRole("button", { name: "Otro" }).click();
    await sheet.getByRole("button", { name: "Listo" }).click();
    await next(page);
    await expect(page).toHaveURL(STEP_6);
    expect((await saved(d.id)).updated_by).toBe(t[role].id);
  }
  expect((await saved(d.id)).damages).toEqual(
    DRAWINGS.car
      .filter((z) => Object.values<string>(zones).includes(z))
      .map((zone) => ({ zone, kind: "other" })),
  );

  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto(stepUrl(d.id));
  await expect(
    mechanic.getByText("Recibir es para Dueño, Administración y Recepción"),
  ).toBeVisible();
  await expect(mechanic.locator("svg [data-zone]")).toHaveCount(0);
  await expect(mechanic.getByText("Capó")).toHaveCount(0);
});
