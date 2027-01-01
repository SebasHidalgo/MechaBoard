import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { DRAWINGS, kindLabel, kindsOf, zoneLabel } from "../../src/lib/damage";
import { signIn } from "../support/auth";
import {
  arranged,
  drawn,
  marked,
  next,
  otherSide,
  running,
  showing,
  STEP_6,
  stepRefused,
  stepSettled,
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
  ["heavy_truck", "truck", "rear", "right_cargo_side"],
  ["tractor_unit", "tractor", "left_fuel_tank", "chassis"],
  ["bus", "bus", "front_door", "left_middle_side"],
  ["motorcycle", "motorcycle", "tank", "seat"],
  ["quad", "quad", "right_side", "front_rack"],
  ["special_equipment", "other", "top", "lights"],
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
      const zones: readonly string[] = DRAWINGS[drawing];
      for (const zone of zones)
        await expect(zoneButton(page, zone)).toHaveCount(1);
      const shown = () =>
        page
          .locator("svg [data-zone]:visible")
          .evaluateAll((all) =>
            all.map((el) => (el as SVGElement).dataset.zone!),
          );
      const seen = new Set(await shown());
      // The other two views show the rest.
      await otherSide(page).click();
      for (const zone of await shown()) seen.add(zone);
      expect([...seen].sort()).toEqual([...zones].sort());
      await expect(page.locator("svg [data-marked]")).toHaveCount(0);

      // A tap on the zone: only its own damages, one of them, a note.
      const kinds = (zone: string) =>
        kindsOf(drawing, zone).map((k) => kindLabel(k));
      const tiles = page
        .getByRole("group", { name: "Daños", exact: true })
        .getByRole("button");
      await tap(page, a);
      const sheet = page.getByRole("dialog", { name: zoneLabel(a) });
      await expect(tiles).toHaveText(kinds(a));
      await sheet.getByRole("button", { name: "Golpe" }).click();
      await sheet.getByRole("textbox", { name: /^Nota/ }).fill("Abajo, viejo");
      await sheet.getByRole("button", { name: "Listo" }).click();
      await expect(sheet).toBeHidden();
      await tap(page, b);
      const other = page.getByRole("dialog", { name: zoneLabel(b) });
      await expect(tiles).toHaveText(kinds(b));
      await tiles.last().click();
      await other.getByRole("button", { name: "Listo" }).click();
      await expect(marked(page).getByRole("listitem")).toHaveCount(2);
      for (const zone of [a, b]) {
        await showing(page, zone);
        await expect(drawn(page, zone)).toHaveAttribute("data-marked", "");
      }
      await expect(zoneButton(page, a)).toHaveAccessibleName(
        `${zoneLabel(a)}: golpe`,
      );

      // Changed from the list, which turns the drawing to it: a second damage on the same part, the note kept.
      await marked(page)
        .getByRole("button", { name: `Cambiar ${zoneLabel(a)}: golpe` })
        .click();
      await expect(drawn(page, a)).toBeVisible();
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
        new RegExp(`${zoneLabel(a)}\\s*Rayón y golpe · Abajo, viejo`),
      ]);
      await showing(page, b);
      await expect(drawn(page, b)).not.toHaveAttribute("data-marked");

      await toReceiving(page);
      const line = page
        .getByRole("definition")
        .filter({ hasText: `${zoneLabel(a)}: rayón y golpe` });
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
        step: 7,
        damage_drawing: drawing,
        damages: [
          { zone: a, kinds: ["scratch", "dent"], note: "Abajo, viejo" },
        ],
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
    step: 7,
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
    "Para elegirlo, quite primero lo marcado.",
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
    damages: [{ zone: "hood", kinds: ["scratch"] }],
  });
});

test("the step is required: «Seguir» with nothing marked stays, said as the step's own message (F2-I2); a mark or «Sin daños visibles» settles it; the same without scripts, at the top of the page", async ({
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

  // Nothing marked, nothing chosen: the step's own message, the drawing and «Sin daños visibles» marked, nothing saved (F2-I2).
  await next(page);
  await stepRefused(page, REQUIRED, "Sin daños visibles");
  await expect(none).toHaveAccessibleDescription("");
  await expect(page).toHaveURL(here);
  expect(await saved(d.id)).toMatchObject({ step: 4, damages: null });

  // A mark makes it go.
  await tap(page, "hood");
  await hood.getByRole("button", { name: "Golpe" }).click();
  await hood.getByRole("button", { name: "Listo" }).click();
  await expect(marked(page).getByRole("listitem")).toHaveCount(1);
  await stepSettled(page, REQUIRED);
  // Unmarked, the step has nothing again: refused again.
  await marked(page).getByRole("button", { name: "Quitar: Capó" }).click();
  await expect(marked(page)).toContainText("Ninguno todavía.");
  await next(page);
  await stepRefused(page, REQUIRED, "Sin daños visibles");
  await expect(page).toHaveURL(here);
  expect(await saved(d.id)).toMatchObject({ step: 4, damages: null });

  // «Sin daños visibles» makes it go too, and the step is saved: step 6 is next.
  await noneChip(page).click();
  await expect(none).toBeChecked();
  await stepSettled(page, REQUIRED);
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect(await saved(d.id)).toMatchObject({ step: 5, damages: [] });
  // The summary waits for step 6: its address leads back there.
  await page.goto(`/app/recibir?recepcion=${d.id}&paso=8`);
  await expect(page).toHaveURL(STEP_6);

  // Without scripts, another draft: the same words at the top of the page, after the refused send.
  const e = await draft(t);
  const plain = await page.context().newPage();
  await plain.route(NO_SCRIPTS, (r) => r.abort());
  await plain.goto(stepUrl(e.id));
  const box = plain.getByRole("checkbox", { name: "Sin daños visibles" });
  await next(plain);
  await expect(plain).toHaveURL(/&paso=5&respuesta=[\w-]+$/);
  await stepRefused(plain, REQUIRED, "Sin daños visibles");
  await expect(box).not.toBeChecked();
  expect(await saved(e.id)).toMatchObject({ step: 4, damages: null });
  await plain.getByText("Sin daños visibles", { exact: true }).click();
  await expect(box).toBeChecked();
  await next(plain);
  await expect(plain).toHaveURL(STEP_6);
  expect(await saved(e.id)).toMatchObject({ step: 5, damages: [] });
});

test.describe.serial("each drawing by the screen's width", () => {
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
    test(`the ${drawing} drawing: each pair of its views on a phone and on a tablet, the four from 1024 px, each as wide as a 360 px phone or more`, async () => {
      const d = await draft(t, type);
      await page.goto(stepUrl(d.id));
      await expect(running(page)).toBeVisible();
      // tests/e2e/vehicle-drawing.spec.ts measures each part's room at that width.
      const views = page.locator("[data-corner]:visible");
      const fits = async (width: number, corners: string[]) => {
        await page.setViewportSize({ width, height: 800 });
        await expect
          .poll(
            () =>
              views.evaluateAll((all) =>
                all.map((el) => (el as HTMLElement).dataset.corner),
              ),
            { message: `${width}` },
          )
          .toEqual(corners);
        const boxes = await views.evaluateAll((all) =>
          all.map((el) => el.querySelector("svg")!.getBoundingClientRect()),
        );
        for (const box of boxes)
          expect(box.width, `${width}`).toBeGreaterThanOrEqual(359.5);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${width}`,
        ).toBe(true);
        // Said only where a part does fade.
        const faded = await views.locator("[data-far]").count();
        await expect(
          page
            .getByText("Las partes apagadas se marcan en «Ver el otro lado».")
            .filter({ visible: true }),
          `${width}`,
        ).toHaveCount(faded && corners.length === 2 ? 1 : 0);
      };
      const [first, second] = [
        ["front_left", "back_right"],
        ["front_right", "back_left"],
      ];
      for (const width of [360, 390, 768]) await fits(width, first);
      await otherSide(page).click();
      for (const width of [768, 390, 360]) await fits(width, second);
      for (const width of [1024, 1440])
        await fits(width, [...first, ...second]);
      await expect(otherSide(page)).toHaveCount(0);
    });
});

test("with a mouse on a computer, a small part's room tints the part itself and nothing else, and leaving the drawing takes the tint away", async ({
  browser,
}) => {
  const t = await team("raton");
  const d = await draft(t, "bus");
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const view = page.locator('[data-corner="front_left"]');
  const tinted = view.locator("svg path.fill-surface-sunken");
  await expect(tinted).toHaveCount(0);
  // The mirror's room for a thumb, by its corner: the mirror is not under the mouse.
  await view
    .locator('[data-room][data-zone="left_mirror"]')
    .hover({ position: { x: 2, y: 2 } });
  await expect(tinted).not.toHaveCount(0);
  const outside = await view.evaluate((el) => {
    const mirror = el
      .querySelector('[data-zone="left_mirror"]:not([data-room])')!
      .getBoundingClientRect();
    return [...el.querySelectorAll("path.fill-surface-sunken")].filter((p) => {
      const box = p.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      return (
        x < mirror.left ||
        x > mirror.right ||
        y < mirror.top ||
        y > mirror.bottom
      );
    }).length;
  });
  expect(outside).toBe(0);
  // Off the drawing, on the step's title.
  await page.getByRole("heading", { level: 2, name: "Daños visibles" }).hover();
  await expect(tinted).toHaveCount(0);
  await expect(page.locator("svg [data-marked]")).toHaveCount(0);
});

test("by keyboard on a computer: each part a button in the drawing's order, its editor a pop-up by it, Escape taking back what was chosen", async ({
  browser,
}) => {
  const t = await team("teclado");
  const d = await draft(t);
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const named = page.locator("[data-name]:visible");

  // The part the keyboard is on is named on the views that show it (a key first: a tap's focus draws nothing).
  await page.keyboard.press("Tab");
  await zoneButton(page, "hood").focus();
  await expect(named).toHaveText(["Capó", "Capó"]);
  await page.keyboard.press("Enter");
  // The damages by the part, with the focus.
  const hood = page.getByRole("dialog", { name: "Capó" });
  const kinds = hood.getByRole("group", { name: "Daños" });
  await expect(kinds.getByRole("button", { name: "Rayón" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(kinds.getByRole("button", { name: "Golpe" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Past the third damage, the note.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(hood.getByRole("textbox", { name: /^Nota/ })).toBeFocused();
  await page.keyboard.type("Hundido al centro");
  // Enter in the note is «Listo», never «Seguir»: the step stays, and the focus goes back to the part.
  await page.keyboard.press("Enter");
  await expect(hood).toHaveCount(0);
  await expect(zoneButton(page, "hood")).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó: golpe");
  await expect(page).toHaveURL(new RegExp(`recepcion=${d.id}&paso=5$`));
  expect((await saved(d.id)).damages).toBeNull();

  // Opened again on its damage; «Quitar» takes the mark and leaves the focus on the first one. Escape gives it all back.
  await page.keyboard.press("Enter");
  await expect(kinds.getByRole("button", { name: "Golpe" })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  const remove = hood.getByRole("button", { name: "Quitar", exact: true });
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(remove).toHaveCount(0);
  await expect(kinds.getByRole("button", { name: "Rayón" })).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó");
  await page.keyboard.press("Escape");
  await expect(hood).toHaveCount(0);
  await expect(zoneButton(page, "hood")).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó: golpe");
  await expect(marked(page).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe · Hundido al centro/,
  ]);

  // A second damage; past the note, «Quitar» and «Cancelar», «Listo» gives the focus back to the part, now named with both; Tab goes on in the drawing's order.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  await expect(hood.getByRole("button", { name: "Listo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(zoneButton(page, "hood")).toBeFocused();
  await expect(zoneButton(page, "hood")).toHaveAccessibleName(
    "Capó: rayón y golpe",
  );
  await page.keyboard.press("Tab");
  await expect(zoneButton(page, "windshield")).toBeFocused();
  await expect(named).toHaveText(["Parabrisas", "Parabrisas"]);

  // A second mark, removed from the list: its row goes, and the focus lands on its zone.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await page
    .getByRole("dialog", { name: "Parabrisas" })
    .getByRole("button", { name: "Listo" })
    .click();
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
      { zone: "hood", kinds: ["scratch", "dent"], note: "Hundido al centro" },
    ],
  });
});

test("on a computer, the editor open by its part closes once «Sin daños visibles» is checked: no kind is chosen under it", async ({
  browser,
}) => {
  const t = await team("panel");
  const d = await draft(t);
  const page = await as(browser, t.owner, { width: 1440, height: 900 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const kinds = page.getByRole("group", { name: "Daños", exact: true });
  await tap(page, "hood");
  await expect(kinds).toBeVisible();
  // Nothing marked yet, so the checkbox is free: checked, it takes the editor away.
  await noneChip(page).click();
  await expect(noneBox(page)).toBeChecked();
  await expect(kinds).toHaveCount(0);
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
    damages: [{ zone: "hood", kinds: ["dent"] }],
  });
});

test("without scripts the step is a list of parts, each with its own damages as checkboxes and a note; a problem at its field; a save that meets another's, the choice", async ({
  page,
}) => {
  const t = await team("sinscripts");
  const d = await draft(t, "pickup");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(stepUrl(d.id));
  const part = (zone: string) =>
    page.getByRole("group", { name: zone, exact: true });
  const kind = (zone: string, damage: string) =>
    part(zone).getByRole("checkbox", { name: damage, exact: true });
  const choose = (zone: string, damage: string) =>
    part(zone).locator("label").filter({ hasText: damage }).click();
  const parts = page.locator("details fieldset:visible");
  const note = (zone: string) =>
    page.getByRole("textbox", { name: `${zone}: nota`, exact: true });
  const none = page.getByRole("checkbox", { name: "Sin daños visibles" });

  // The drawing only shows what is marked: the pickup's zones are a list folded under it, by name.
  await expect(page.locator("[data-corner]:visible")).toHaveCount(2);
  await expect(parts).toHaveCount(0);
  await page.getByText("Marcar en una lista", { exact: true }).click();
  await expect(parts).toHaveCount(DRAWINGS.pickup.length);
  await expect(part("Maletero")).toHaveCount(0);
  // Each part's own damages, and no others.
  const listed = await parts.evaluateAll((all) =>
    all.map((el) => [
      el.querySelector("legend")!.textContent,
      ...[...el.querySelectorAll("label")].map((l) => l.textContent),
    ]),
  );
  expect(listed).toEqual(
    DRAWINGS.pickup.map((zone) => [
      zoneLabel(zone),
      ...kindsOf("pickup", zone).map((k) => kindLabel(k)),
    ]),
  );

  // A note without a damage: said at the part, nothing saved, the note back as sent (docs/forms.md).
  await note("Cajón").fill("Rayado por dentro");
  await next(page);
  await expect(page).toHaveURL(/&paso=5&respuesta=[\w-]+$/);
  await expect(part("Cajón")).toHaveAccessibleDescription(
    "Cajón: elija qué daño tiene, o borre la nota.",
  );
  // Once: at its part, not at the page's top too.
  await expect(
    page.getByText("Cajón: elija qué daño tiene, o borre la nota."),
  ).toHaveCount(1);
  await expect(note("Cajón")).toHaveValue("Rayado por dentro");
  expect((await saved(d.id)).damages).toBeNull();

  // Marks together with «Sin daños visibles»: the step's message, both back as sent.
  await choose("Cajón", "Rayón");
  await choose("Cajón", "Óxido");
  await page.getByText("Sin daños visibles", { exact: true }).click();
  await expect(none).toBeChecked();
  await next(page);
  await stepRefused(
    page,
    "Hay daños marcados. Quítelos, o desmarque «Sin daños visibles».",
    "Sin daños visibles",
  );
  await expect(none).toBeChecked();
  await expect(kind("Cajón", "Rayón")).toBeChecked();
  await expect(kind("Cajón", "Óxido")).toBeChecked();
  await expect(kind("Cajón", "Golpe")).not.toBeChecked();
  expect((await saved(d.id)).damages).toBeNull();

  // «Sin daños visibles» unchecked: both damages and their note, saved; the summary says them.
  await page.getByText("Sin daños visibles", { exact: true }).click();
  await expect(none).not.toBeChecked();
  await toReceiving(page);
  await expect(
    page.getByRole("definition").filter({ hasText: "Cajón: rayón y óxido" }),
  ).toContainText("Rayado por dentro");
  const mine = [
    { zone: "bed", kinds: ["scratch", "rust"], note: "Rayado por dentro" },
  ];
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "pickup",
    damages: mine,
  });

  // The page left open while the owner saves the step: the choice, both versions in words.
  await page.goto(stepUrl(d.id));
  await page.getByText("Marcar en una lista", { exact: true }).click();
  await expect(kind("Cajón", "Óxido")).toBeChecked();
  await choose("Compuerta", "Golpe");
  await written(
    t.owner,
    "UPDATE receptions SET damages = $2::jsonb WHERE id = $1 RETURNING id",
    [d.id, JSON.stringify([{ zone: "front", kinds: ["broken"] }])],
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
    .filter({ hasText: "Frente: quebrado" });
  await expect(both).toContainText("Cajón: rayón y óxido (Rayado por dentro)");
  await expect(both).toContainText("Compuerta: golpe");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page).toHaveURL(/&paso=5&aviso=recepcion-lo-suyo$/);
  expect(await saved(d.id)).toMatchObject({
    damages: [...mine, { zone: "tailgate", kinds: ["dent"] }],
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
    await sheet.getByRole("button", { name: "Óxido" }).click();
    await sheet.getByRole("button", { name: "Listo" }).click();
    await next(page);
    await expect(page).toHaveURL(STEP_6);
    expect((await saved(d.id)).updated_by).toBe(t[role].id);
  }
  expect((await saved(d.id)).damages).toEqual(
    DRAWINGS.car
      .filter((z) => Object.values<string>(zones).includes(z))
      .map((zone) => ({ zone, kinds: ["rust"] })),
  );

  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto(stepUrl(d.id));
  await expect(
    mechanic.getByText("Recibir es para Dueño, Administración y Recepción"),
  ).toBeVisible();
  await expect(mechanic.locator("svg [data-zone]")).toHaveCount(0);
  await expect(mechanic.getByText("Capó")).toHaveCount(0);
});

test("without scripts, a note with no damage yet on a save that meets another's: the choice shows it, and «Guardar lo mío» brings it back to its part", async ({
  page,
}) => {
  const t = await team("notasola");
  const d = await draft(t, "pickup");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(stepUrl(d.id));
  const part = (zone: string) =>
    page.getByRole("group", { name: zone, exact: true });
  const choose = (zone: string, damage: string) =>
    part(zone).locator("label").filter({ hasText: damage }).click();
  const roof = part("Techo").getByRole("textbox");
  await page.getByText("Marcar en una lista", { exact: true }).click();
  await choose("Cajón", "Óxido");
  await roof.fill("Cerca de la antena");
  await written(
    t.owner,
    "UPDATE receptions SET damages = $2::jsonb WHERE id = $1 RETURNING id",
    [d.id, JSON.stringify([{ zone: "front", kinds: ["broken"] }])],
  );
  await next(page);
  await expect(page).toHaveURL(/&paso=5&conflicto=1$/);
  const both = page
    .getByRole("definition")
    .filter({ hasText: "Frente: quebrado" });
  await expect(both).toContainText("Cajón: óxido");
  await expect(both).toContainText(
    "Techo: nota sin daño elegido (Cerca de la antena)",
  );
  // Theirs stays until the note has its damage, or goes.
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(part("Techo")).toContainText(
    "Techo: elija qué daño tiene, o borre la nota.",
  );
  await expect(roof).toHaveValue("Cerca de la antena");
  await choose("Techo", "Golpe");
  // Theirs was seen and mine chosen: nothing is asked again.
  await next(page);
  await expect(page).toHaveURL(/&paso=6$/);
  const { damages } = await saved(d.id);
  expect(damages).toHaveLength(2);
  expect(damages).toEqual(
    expect.arrayContaining([
      { zone: "bed", kinds: ["rust"] },
      { zone: "roof", kinds: ["dent"], note: "Cerca de la antena" },
    ]),
  );
});
