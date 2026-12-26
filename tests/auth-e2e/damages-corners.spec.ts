import { readFileSync } from "node:fs";
import type { Browser, Page, Response } from "@playwright/test";
import pg from "pg";
import car from "../../src/components/domain/vehicle-drawing/views/car";
import pickup from "../../src/components/domain/vehicle-drawing/views/pickup";
import suv from "../../src/components/domain/vehicle-drawing/views/suv";
import van from "../../src/components/domain/vehicle-drawing/views/van";
import { zoneLabel } from "../../src/lib/damage";
import { signIn } from "../support/auth";
import {
  arranged,
  drawn,
  marked,
  next,
  otherSide,
  type Person,
  running,
  STEP_6,
  stepUrl,
  tap,
  zoneButton,
} from "../support/damages";
import { linked, unlock } from "../support/link-code";
import { markedBefore } from "../support/marked-before";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";

// Step 5's vehicles from their four corners (DANOS3; docs/f2.md, R8): their views by width, closing without a mark, each part's damages, the marks of before, and one drawing loaded.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const shop = arranged(db);
const { team, draft, saved } = shop;

const PHONE = { width: 390, height: 844 };
const COMPUTER = { width: 1440, height: 900 };
async function as(browser: Browser, who: Person, viewport = PHONE) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
const editor = (page: Page, zone: string) =>
  page.getByRole("dialog", { name: zoneLabel(zone) });
const tiles = (page: Page) =>
  page.getByRole("group", { name: "Daños", exact: true }).getByRole("button");
const rows = (page: Page) => marked(page).getByRole("listitem");
/** A tap where the open part is now, over the editor: nothing scrolls. */
async function tapOpen(page: Page, zone: string) {
  const box = (await page.locator(`[data-part="${zone}"]`).boundingBox())!;
  await page.mouse.click(box.x + 1, box.y + 1);
}

for (const [name, viewport] of [
  ["a phone", PHONE],
  ["a computer", COMPUTER],
] as const)
  test(`on ${name}, an open part closes without a mark by tapping it again, by «Cancelar» and by Escape: nothing is saved, and a marked part keeps what it had`, async ({
    browser,
  }) => {
    const t = await team("cerrar");
    const d = await draft(t);
    const page = await as(browser, t.reception, viewport);
    await page.goto(stepUrl(d.id));
    await expect(running(page)).toBeVisible();
    // A door already marked, with its note.
    await tap(page, "left_front_door");
    await tiles(page).filter({ hasText: "Golpe" }).click();
    const note = page.getByRole("textbox", { name: /^Nota/ });
    await note.fill("Junto a la manija");
    await page.getByRole("button", { name: "Listo" }).click();
    const door = [/Puerta delantera izquierda\s*Golpe · Junto a la manija/];
    await expect(rows(page)).toHaveText(door);

    const ways: [string, (zone: string) => Promise<void>][] = [
      ["again", (zone) => tapOpen(page, zone)],
      [
        "Cancelar",
        () => page.getByRole("button", { name: "Cancelar" }).click(),
      ],
      ["Escape", () => page.keyboard.press("Escape")],
    ];
    for (const [way, close] of ways)
      await test.step(way, async () => {
        // Opened and closed, with nothing chosen.
        await tap(page, "hood");
        await expect(editor(page, "hood")).toBeVisible();
        await close("hood");
        await expect(editor(page, "hood")).toHaveCount(0);
        // Two damages and a note chosen, then closed: none of it stays.
        await tap(page, "hood");
        await tiles(page).filter({ hasText: "Rayón" }).click();
        await tiles(page).filter({ hasText: "Óxido" }).click();
        await note.fill("No va");
        await expect(page.getByText("Marcados (2)")).toBeAttached();
        await close("hood");
        await expect(editor(page, "hood")).toHaveCount(0);
        await expect(rows(page)).toHaveText(door);
        await expect(zoneButton(page, "hood")).toHaveAccessibleName("Capó");
        // The marked one, changed and closed: as it was.
        await tap(page, "left_front_door");
        await tiles(page).filter({ hasText: "Rayón" }).click();
        await tiles(page).filter({ hasText: "Golpe" }).click();
        await note.fill("Otra cosa");
        await close("left_front_door");
        await expect(editor(page, "left_front_door")).toHaveCount(0);
        await expect(rows(page)).toHaveText(door);
      });
    expect((await saved(d.id)).damages).toBeNull();
    await next(page);
    await expect(page).toHaveURL(STEP_6);
    expect((await saved(d.id)).damages).toEqual([
      {
        zone: "left_front_door",
        kinds: ["dent"],
        note: "Junto a la manija",
      },
    ]);
  });

test("«Listo», another part or a tap outside keeps what was chosen; the last damage taken off keeps the note ready for the next", async ({
  browser,
}) => {
  const t = await team("quedar");
  const d = await draft(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  await tap(page, "hood");
  await tiles(page).filter({ hasText: "Rayón" }).click();
  // Another part over the open sheet: this one's editor takes its place.
  await tapOpen(page, "windshield");
  await expect(editor(page, "windshield")).toBeVisible();
  await expect(editor(page, "hood")).toHaveCount(0);
  await tiles(page).filter({ hasText: "Astillado" }).click();
  const note = page.getByRole("textbox", { name: /^Nota/ });
  await note.fill("Del lado del chofer");
  await tiles(page).filter({ hasText: "Astillado" }).click();
  await expect(note).toBeDisabled();
  await tiles(page).filter({ hasText: "Quebrado" }).click();
  await expect(note).toHaveValue("Del lado del chofer");
  // Outside the drawing: the sheet goes, the mark stays.
  await page.mouse.click(20, 90);
  await expect(editor(page, "windshield")).toHaveCount(0);
  await expect(rows(page)).toHaveText([
    /Capó\s*Rayón/,
    /Parabrisas\s*Quebrado · Del lado del chofer/,
  ]);
});

test("two views and «Ver el otro lado» under 1024 px, the four at once from there; the keyboard and the list turn it to the part they name", async ({
  browser,
}) => {
  const t = await team("vistas");
  const d = await draft(t);
  const page = await as(browser, t.reception, { width: 360, height: 780 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const corners = () =>
    page
      .locator("[data-corner]:visible")
      .evaluateAll((all) =>
        all.map((el) => (el as HTMLElement).dataset.corner),
      );
  const first = ["front_left", "back_right"];
  const second = ["front_right", "back_left"];
  for (const width of [360, 390, 768, 1023]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(corners, { message: `${width}` }).toEqual(first);
    await expect(otherSide(page)).toBeVisible();
    await expect(
      page.getByText("Las partes apagadas se marcan en «Ver el otro lado»."),
    ).toBeVisible();
  }
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(corners, { message: `${width}` })
      .toEqual([...first, ...second]);
    await expect(otherSide(page)).toHaveCount(0);
    // No view past the page's edge.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await otherSide(page).click();
  await expect.poll(corners).toEqual(second);
  await expect(
    page.getByText("El frente y el lado derecho. Atrás y el lado izquierdo."),
  ).toBeAttached();
  // The keyboard on a part of the first side: the drawing turns to it.
  await page.keyboard.press("Tab");
  await zoneButton(page, "left_headlight").focus();
  await expect.poll(corners).toEqual(first);
  await expect(drawn(page, "left_headlight")).toBeVisible();
  await page.keyboard.press("Enter");
  await tiles(page).filter({ hasText: "Opaco" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  // The list, from the other side.
  await otherSide(page).click();
  await expect.poll(corners).toEqual(second);
  await marked(page)
    .getByRole("button", { name: "Cambiar Faro izquierdo: opaco" })
    .click();
  await expect.poll(corners).toEqual(first);
  await expect(editor(page, "left_headlight")).toBeVisible();
});

// Each kind of part, and what it may have (docs/f2.md, DANOS3).
const OFFERED = {
  hood: ["Rayón", "Golpe", "Óxido"],
  trunk: ["Rayón", "Golpe", "Óxido"],
  left_rear_fender: ["Rayón", "Golpe", "Óxido"],
  front: ["Rayón", "Golpe", "Quebrado"],
  rear: ["Rayón", "Golpe", "Quebrado"],
  windshield: ["Astillado", "Quebrado"],
  right_front_window: ["Astillado", "Quebrado"],
  left_headlight: ["Quebrado", "Opaco"],
  right_headlight: ["Quebrado", "Opaco"],
  left_taillight: ["Quebrado", "Opaco"],
  right_taillight: ["Quebrado", "Opaco"],
  left_mirror: ["Rayón", "Quebrado", "Suelto", "Falta"],
  right_front_wheel: [
    "Desinflada",
    "Estallada",
    "Gastada",
    "Aro rayado",
    "Aro golpeado",
  ],
};

test("each part offers only its own damages, several at once; «Maletero», «Parte de atrás» and the lights are parts of their own", async ({
  browser,
}) => {
  const t = await team("tabla");
  const d = await draft(t);
  const page = await as(browser, t.reception, COMPUTER);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  for (const [zone, kinds] of Object.entries(OFFERED)) {
    await tap(page, zone);
    await expect(editor(page, zone)).toBeVisible();
    await expect(tiles(page)).toHaveText(kinds);
    await page.keyboard.press("Escape");
    await expect(editor(page, zone)).toHaveCount(0);
  }
  for (const [zone, says] of [
    ["trunk", "La tapa completa, por arriba y por atrás."],
    ["rear", "Con el búmper y el panel que lo rodea."],
  ]) {
    await tap(page, zone);
    await expect(editor(page, zone)).toContainText(says);
    await page.keyboard.press("Escape");
  }
  // Several on a wheel, one on each light.
  await tap(page, "right_front_wheel");
  for (const kind of ["Gastada", "Desinflada", "Aro golpeado"])
    await tiles(page).filter({ hasText: kind }).click();
  for (const zone of ["left_headlight", "right_taillight"]) {
    await tap(page, zone);
    await tiles(page).filter({ hasText: "Opaco" }).click();
  }
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(rows(page)).toHaveText([
    /Faro izquierdo\s*Opaco/,
    /Llanta delantera derecha\s*Desinflada, gastada y aro golpeado/,
    /Stop derecho\s*Opaco/,
  ]);
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect((await saved(d.id)).damages).toEqual([
    { zone: "left_headlight", kinds: ["dull"] },
    { zone: "right_front_wheel", kinds: ["flat", "worn", "rim_dent"] },
    { zone: "right_taillight", kinds: ["dull"] },
  ]);
});

test("on a phone, the part being marked stays in sight over its sheet, wherever the page was", async ({
  browser,
}) => {
  const t = await team("hoja");
  const d = await draft(t);
  const page = await as(browser, t.reception, { width: 360, height: 740 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  for (const zone of ["roof", "left_front_wheel", "right_rear_wheel", "rear"]) {
    await tap(page, zone);
    await expect
      .poll(
        async () => {
          const part = (await drawn(page, zone).boundingBox())!;
          const sheet = (await editor(page, zone).boundingBox())!;
          return part.y >= 64 && part.y + part.height <= sheet.y;
        },
        { message: zone },
      )
      .toBe(true);
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(editor(page, zone)).toHaveCount(0);
  }
});

const BEFORE = [
  { zone: "front", kind: "other", note: "Placa doblada" },
  { zone: "roof", kind: "broken" },
] as const;
const AS_KEPT = [
  { zone: "front", kinds: ["other"], note: "Placa doblada" },
  { zone: "roof", kinds: ["broken"] },
];

test("the marks of before stay as they are: on the reception's page and in a correction, where each part offers what it had with its own damages", async ({
  browser,
}) => {
  const t = await team("antes");
  const d = await draft(t);
  await receiveAsOwner(db, "id = $1", [d.id], { set: "damages = '[]'" });
  await markedBefore(db, d.id, [...BEFORE]);
  const page = await as(browser, t.owner);
  await page.goto(`/app/recepciones/${d.id}`);
  const list = page.getByRole("definition").filter({ hasText: "Frente: otro" });
  await expect(list).toContainText("Placa doblada");
  await expect(list).toContainText("Techo: quebrado");
  for (const zone of ["front", "roof"])
    await expect(drawn(list, zone)).toHaveAttribute("data-marked", "");
  await expect(list.locator("[data-number]")).toHaveText(["1", "2"]);

  // Its correction: both there, «Otro» and «Quebrado» offered where they were, and nowhere else.
  await page.getByRole("link", { name: "Corregir los daños visibles" }).click();
  await expect(running(page)).toBeVisible();
  await expect(rows(page)).toHaveText([
    /Frente\s*Otro · Placa doblada/,
    /Techo\s*Quebrado/,
  ]);
  await tap(page, "front");
  await expect(tiles(page)).toHaveText(["Rayón", "Golpe", "Quebrado", "Otro"]);
  await page.getByRole("button", { name: "Cancelar" }).click();
  await tap(page, "hood");
  await expect(tiles(page)).toHaveText(["Rayón", "Golpe", "Óxido"]);
  await tiles(page).filter({ hasText: "Óxido" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  await page.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${d.id}(\\?|$)`));
  expect((await saved(d.id)).damages).toEqual([
    AS_KEPT[0],
    { zone: "hood", kinds: ["rust"] },
    AS_KEPT[1],
  ]);
});

test("the customer's link shows the marks of before on the new drawing", async ({
  page,
}) => {
  const t = await team("enlace");
  const l = await linked(shop, t);
  await markedBefore(db, l.id, [...BEFORE]);
  await unlock(page, l.path, l.email);
  const block = page.getByRole("region", { name: "Daños que ya tenía" });
  await expect(block).toContainText("Frente: otro");
  await expect(block).toContainText("Placa doblada");
  await expect(block).toContainText("Techo: quebrado");
  for (const zone of ["front", "roof"])
    await expect(drawn(block, zone)).toHaveAttribute("data-marked", "");
  // To read only: no part is a button, and no side is turned.
  await expect(block.locator("[data-part]")).toHaveCount(0);
  await expect(otherSide(page)).toHaveCount(0);
});

// Something only one drawing's file holds.
const FLAT = ["truck", "tractor", "bus", "motorcycle", "quad", "other"];
const MARKERS: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries({ car, suv, van, pickup }).map(([name, views]) => [
      name,
      views.front_left.zones.roof.d.slice(0, 80),
    ]),
  ),
  ...Object.fromEntries(
    FLAT.map((name) => {
      const source = readFileSync(
        `src/components/domain/vehicle-drawing/flat/${name}.ts`,
        "utf8",
      );
      const paths = source.match(/"[-@\d][^"\n]{24,}"/g)!;
      const longest = paths.sort((a, b) => b.length - a.length)[0];
      return [name, longest.slice(1, -1)];
    }),
  ),
};
const inside = (text: string) =>
  Object.keys(MARKERS).filter((name) => text.includes(MARKERS[name]));

test("only the chosen type's drawing is loaded in the step, and none on the reception's page nor on the link: they come drawn", async ({
  browser,
}) => {
  expect(new Set(Object.values(MARKERS)).size).toBe(10);
  const t = await team("una");
  const page = await as(browser, t.reception);
  const loaded: Promise<string[]>[] = [];
  page.on("response", (r: Response) => {
    if (r.request().resourceType() === "script" && r.ok())
      loaded.push(
        r.text().then(
          (text) => inside(text),
          () => [],
        ),
      );
  });
  for (const [type, drawing] of [
    ["suv", "suv"],
    ["bus", "bus"],
  ] as const) {
    const d = await draft(t, type);
    loaded.length = 0;
    // Before step 5, none.
    await page.goto(stepUrl(d.id, 4));
    await expect(
      page.getByRole("heading", { level: 2, name: /Kilometraje/ }),
    ).toBeVisible();
    await page.waitForLoadState("load");
    expect((await Promise.all(loaded)).flat()).toEqual([]);
    await page.goto(stepUrl(d.id));
    await expect(running(page)).toBeVisible();
    await expect
      .poll(async () => [...new Set((await Promise.all(loaded)).flat())])
      .toEqual([drawing]);
    await receiveAsOwner(db, "id = $1", [d.id], {
      set: `damages = '[{"zone":"roof","kinds":["dent"]}]'`,
    });
    loaded.length = 0;
    await page.goto(`/app/recepciones/${d.id}`);
    await expect(drawn(page, "roof")).toBeVisible();
    await page.waitForLoadState("load");
    expect((await Promise.all(loaded)).flat()).toEqual([]);
  }
  const l = await linked(shop, t);
  await markedBefore(db, l.id, [...BEFORE]);
  loaded.length = 0;
  await unlock(page, l.path, l.email);
  await expect(drawn(page, "roof")).toBeVisible();
  await page.waitForLoadState("load");
  expect(loaded.length).toBeGreaterThan(0);
  expect((await Promise.all(loaded)).flat()).toEqual([]);
});

/** Tells a drawing's own file from the page's others, learnt on a first visit. */
async function fileOf(page: Page, drawing: string, url: string) {
  const files: string[] = [];
  page.on("response", async (r) => {
    if (r.request().resourceType() !== "script" || !r.ok()) return;
    if (inside(await r.text().catch(() => "")).includes(drawing))
      files.push(r.url());
  });
  await page.goto(url);
  await expect.poll(() => files.length).toBeGreaterThan(0);
  return ({ href }: URL) => files.includes(href);
}

test("a drawing still on its way holds no one: «Sin daños visibles» and the list save the step", async ({
  browser,
}) => {
  const t = await team("camino");
  const d = await draft(t, "suv");
  const page = await as(browser, t.reception);
  const own = await fileOf(page, "suv", stepUrl(d.id));
  let held = 0;
  // Never answered: the file is on its way for the whole test.
  await page.route(own, () => void held++);
  await page.goto(stepUrl(d.id), { waitUntil: "commit" });
  await expect.poll(() => held).toBeGreaterThan(0);
  await page.getByText("Marcar en una lista").click();
  await page
    .getByRole("group", { name: "Capó", exact: true })
    .locator("label")
    .filter({ hasText: "Golpe" })
    .click();
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect((await saved(d.id)).damages).toEqual([
    { zone: "hood", kinds: ["dent"] },
  ]);
});

test("a drawing that does not arrive leaves the step working: it says so, and the list marks", async ({
  browser,
}) => {
  const t = await team("sinpieza");
  const d = await draft(t, "suv");
  const page = await as(browser, t.reception);
  const own = await fileOf(page, "suv", stepUrl(d.id));
  await page.route(own, (r) => r.abort());
  await page.reload();
  await expect(
    page.getByText(
      "No se pudo cargar el dibujo. Marque los daños en la lista.",
    ),
  ).toBeVisible();
  const hood = page.getByRole("group", { name: "Capó", exact: true });
  await expect(hood).toBeVisible();
  await hood.locator("label").filter({ hasText: "Golpe" }).click();
  await expect(rows(page)).toHaveText([/Capó\s*Golpe/]);
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect((await saved(d.id)).damages).toEqual([
    { zone: "hood", kinds: ["dent"] },
  ]);
});
