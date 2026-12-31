import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import {
  type Drawing,
  DRAWINGS,
  kindLabel,
  kindsOf,
  type Mark,
  zoneLabel,
} from "../../src/lib/damage";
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
} from "../support/damages";
import { linked, unlock } from "../support/link-code";
import { markedBefore, type OldMark } from "../support/marked-before";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// The six drawings of DANOS4 (docs/f2.md, "Parts and damages"): each part's own damages, the marks of before on their three pages, and the step without scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const shop = arranged(db);
const { team, draft, saved } = shop;

// Each one's vehicle type; two marks as production saved them, one in each of its shapes, and their words; and a damage of today on a part it did not have.
const SIX: {
  type: string;
  drawing: Drawing;
  old: [OldMark, Mark];
  says: [string, string];
  now: Mark;
}[] = [
  {
    type: "heavy_truck",
    drawing: "truck",
    old: [
      { zone: "cargo", kind: "other", note: "Lona rota" },
      { zone: "left_front_wheel", kinds: ["dent", "other"] },
    ],
    says: ["Carga o furgón: otro", "Llanta delantera izquierda: golpe y otro"],
    now: { zone: "cargo_doors", kinds: ["rust"] },
  },
  {
    type: "tractor_unit",
    drawing: "tractor",
    old: [
      { zone: "chassis", kind: "other", note: "Quinta rueda floja" },
      { zone: "left_chassis_side", kinds: ["broken"] },
    ],
    says: [
      "Chasis y quinta rueda: otro",
      "Costado izquierdo del chasis: quebrado",
    ],
    now: { zone: "left_fuel_tank", kinds: ["dent"] },
  },
  {
    type: "midibus",
    drawing: "bus",
    old: [
      { zone: "rear_glass", kind: "scratch", note: "Con el rótulo" },
      { zone: "left_middle_side", kinds: ["broken", "other"] },
    ],
    says: [
      "Vidrio trasero: rayón",
      "Costado izquierdo, al centro: quebrado y otro",
    ],
    now: { zone: "front_door", kinds: ["broken"] },
  },
  {
    type: "moped",
    drawing: "motorcycle",
    old: [
      { zone: "seat", kind: "broken", note: "Costura abierta" },
      { zone: "exhaust", kinds: ["other"] },
    ],
    says: ["Asiento: quebrado", "Escape: otro"],
    now: { zone: "left_fairing", kinds: ["missing"] },
  },
  {
    type: "quad",
    drawing: "quad",
    old: [
      { zone: "handlebar", kind: "dent", note: "Puño flojo" },
      { zone: "left_side", kinds: ["other"] },
    ],
    says: ["Manubrio y tablero: golpe", "Costado izquierdo: otro"],
    now: { zone: "front_rack", kinds: ["bent"] },
  },
  {
    type: "special_equipment",
    drawing: "other",
    old: [
      { zone: "top", kind: "other", note: "Brazo descuadrado" },
      { zone: "left_side", kinds: ["broken"] },
    ],
    says: ["Parte de arriba: otro", "Costado izquierdo: quebrado"],
    now: { zone: "lights", kinds: ["dull"] },
  },
];

const tiles = (page: Page) =>
  page.getByRole("group", { name: "Daños", exact: true }).getByRole("button");
const own = (drawing: Drawing, zone: string) =>
  kindsOf(drawing, zone).map(kindLabel);

test.describe.serial("each of the six drawings", () => {
  let t: Awaited<ReturnType<typeof team>>;
  let phone: Page;
  let computer: Page;
  let page: Page;
  const signedIn = async (browser: Browser, width: number, height: number) => {
    const context = await browser.newContext({
      viewport: { width, height },
      ...(width >= 1024 && { isMobile: false, hasTouch: false }),
    });
    const first = await context.newPage();
    await signIn(first, t.owner.email);
    return first;
  };
  test.beforeAll(async ({ browser }) => {
    t = await team("seis");
    phone = await signedIn(browser, 390, 844);
    computer = await signedIn(browser, 1440, 900);
  });
  test.afterEach(() => page?.close());
  test.afterAll(async () => {
    await phone?.context().close();
    await computer?.context().close();
  });

  for (const { type, drawing, old, says, now } of SIX) {
    test(`${drawing}: each part offers its own damages and no others`, async () => {
      page = await computer.context().newPage();
      const d = await draft(t, type);
      await page.goto(stepUrl(d.id));
      await expect(running(page)).toBeVisible();
      for (const zone of DRAWINGS[drawing]) {
        await tap(page, zone);
        const editor = page.getByRole("dialog", {
          name: zoneLabel(zone),
          exact: true,
        });
        await expect(editor).toBeVisible();
        await expect(tiles(page), zone).toHaveText(own(drawing, zone));
        await page.keyboard.press("Escape");
        await expect(editor).toHaveCount(0);
      }
    });

    test(`${drawing}: a reception of before keeps its marks on its page, on the customer's link and through a correction`, async ({
      browser,
    }) => {
      const l = await linked(shop, t, type);
      await markedBefore(db, l.id, old, drawing);
      const zones = old.map((m) => m.zone);
      const shown = async (on: Page) => {
        // The drawing's own line: a corrected one says them in its history too.
        const block = on
          .getByRole("definition")
          .filter({ has: on.locator("svg [data-marked]") });
        for (const words of [...says, old[0].note!])
          await expect(block).toContainText(words);
        for (const zone of zones)
          await expect(drawn(block, zone)).toHaveAttribute("data-marked", "");
      };
      page = await phone.context().newPage();
      await page.goto(`/app/recepciones/${l.id}`);
      await shown(page);

      const visit = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      const customer = await visit.newPage();
      await unlock(customer, l.path, l.email);
      const block = customer.getByRole("region", {
        name: "Daños que ya tenía",
      });
      for (const words of [...says, old[0].note!])
        await expect(block).toContainText(words);
      for (const zone of zones)
        await expect(drawn(block, zone)).toHaveAttribute("data-marked", "");
      await visit.close();

      // Its correction: each old mark offers what it had with its part's own, and a damage of today goes beside them.
      await page
        .getByRole("link", { name: "Corregir los daños visibles" })
        .click();
      await expect(running(page)).toBeVisible();
      await expect(marked(page).getByRole("listitem")).toHaveCount(2);
      const had = [...("kind" in old[0] ? [old[0].kind] : []), ...old[1].kinds];
      for (const [i, zone] of zones.entries()) {
        await tap(page, zone);
        const labels = await tiles(page).allTextContents();
        const kept = (i ? old[1].kinds : [had[0]]).map(kindLabel);
        expect(new Set(labels), zone).toEqual(
          new Set([...own(drawing, zone), ...kept]),
        );
        await page.getByRole("button", { name: "Cancelar" }).click();
      }
      await tap(page, now.zone);
      await tiles(page)
        .filter({ hasText: kindLabel(now.kinds[0]) })
        .click();
      await page.getByRole("button", { name: "Listo" }).click();
      await page.getByRole("button", { name: "Guardar corrección" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/app/recepciones/${l.id}(\\?|$)`),
      );
      await shown(page);
      const kept = [
        { zone: zones[0], kinds: [had[0]], note: old[0].note },
        old[1],
        now,
      ];
      const { damages } = await saved(l.id);
      expect(damages).toHaveLength(3);
      expect(damages).toEqual(expect.arrayContaining(kept));
    });

    test(`${drawing}: without scripts, the step is the list of its parts with their damages`, async () => {
      page = await phone.context().newPage();
      await page.route(NO_SCRIPTS, (r) => r.abort());
      const d = await draft(t, type);
      await page.goto(stepUrl(d.id));
      await expect(page.locator("[data-corner]:visible")).toHaveCount(2);
      await page.getByText("Marcar en una lista", { exact: true }).click();
      const listed = await page
        .locator("details fieldset:visible")
        .evaluateAll((all) =>
          all.map((el) => [
            el.querySelector("legend")!.textContent,
            ...[...el.querySelectorAll("label")].map((l) => l.textContent),
          ]),
        );
      expect(listed).toEqual(
        DRAWINGS[drawing].map((zone) => [
          zoneLabel(zone),
          ...own(drawing, zone),
        ]),
      );
      const part = page.getByRole("group", {
        name: zoneLabel(now.zone),
        exact: true,
      });
      await part
        .locator("label")
        .filter({ hasText: kindLabel(now.kinds[0]) })
        .click();
      await part.getByRole("textbox").fill("Ya venía así");
      await next(page);
      await expect(page).toHaveURL(STEP_6);
      expect(await saved(d.id)).toMatchObject({
        damage_drawing: drawing,
        damages: [{ ...now, note: "Ya venía así" }],
      });
    });
  }

  test("a correction that changes nothing leaves a mark of before as it was", async () => {
    page = await phone.context().newPage();
    const d = await draft(t, "bus");
    await receiveAsOwner(db, "id = $1", [d.id], { set: "damages = '[]'" });
    await markedBefore(db, d.id, [SIX[2].old[1]], "bus");
    await page.goto(`/app/recepciones/${d.id}/corregir?paso=5`);
    await expect(running(page)).toBeVisible();
    await page.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(
      toast(
        page,
        "alert",
        "No hay nada que corregir: es lo mismo que ya está anotado.",
      ),
    ).toBeVisible();
    expect((await saved(d.id)).damages).toEqual([SIX[2].old[1]]);
  });
});
