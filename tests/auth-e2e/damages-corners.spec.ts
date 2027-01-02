import type { Browser, Page, Response } from "@playwright/test";
import pg from "pg";
import { zoneLabel } from "../../src/lib/damage";
import { signIn } from "../support/auth";
import {
  arranged,
  atRest,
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
import { DRAWN_BY, fileOf, inside } from "../support/drawing-files";
import { linked, unlock } from "../support/link-code";
import { markedBefore } from "../support/marked-before";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Step 5's vehicles from their four corners (DANOS3; docs/f2.md, R8): their views by width, closing without a mark, each part's damages, the marks of before, and one drawing loaded.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const shop = arranged(db);
const { team, draft, saved } = shop;

const PHONE = { width: 390, height: 844 };
const COMPUTER = { width: 1440, height: 900 };
// Who signs in, or a page of theirs: the same session, with no second code.
async function as(browser: Browser, who: Person | Page, viewport = PHONE) {
  const signed =
    "email" in who ? undefined : await who.context().storageState();
  // From 1024 px a computer with its mouse; under it, the project's own phone.
  const context = await browser.newContext({
    viewport,
    storageState: signed,
    ...(viewport.width >= 1024 && { isMobile: false, hasTouch: false }),
  });
  const page = await context.newPage();
  if ("email" in who) await signIn(page, who.email);
  return page;
}
const editor = (page: Page, zone: string) =>
  page.getByRole("dialog", { name: zoneLabel(zone) });
const tiles = (page: Page) =>
  page.getByRole("group", { name: "Daños", exact: true }).getByRole("button");
const rows = (page: Page) => marked(page).getByRole("listitem");
/** A tap where the open part is now, over the editor: nothing scrolls. */
async function tapOpen(page: Page, zone: string) {
  await atRest(page);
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
        const own = page.locator('[data-part="hood"]');
        await expect(own).toHaveAttribute("aria-haspopup", "dialog");
        await expect(own).toHaveAttribute("aria-expanded", "true");
        await close("hood");
        await expect(own).toHaveAttribute("aria-expanded", "false");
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

test.afterEach(async () => {
  const log = (globalThis as any).__log as string[] | undefined;
  if (log && test.info().status !== test.info().expectedStatus)
    console.log("DIAG DRAWING\n" + log.slice(-200).map((l) => "DIAG " + l).join("\n"));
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
  // Only the button's turn is announced: the keyboard hears the part.
  await expect(
    page.getByText("El frente y el lado izquierdo. Atrás y el lado derecho."),
  ).toHaveCount(0);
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

test("every view is as wide as a 360 px phone or more, in the step and in its correction: each part keeps a thumb's room", async ({
  browser,
}) => {
  const t = await team("ancho");
  const d = await draft(t);
  const page = await as(browser, t.owner, { width: 360, height: 780 });
  const narrow = async () => {
    const found: string[] = [];
    for (const [width, bar] of [
      [360, 0],
      [768, 0],
      [1024, 0],
      // A computer's own scrollbar.
      [1024, 15],
      [1280, 15],
      [1440, 15],
    ]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate((px) => {
        document.documentElement.style.paddingRight = `${px}px`;
      }, bar);
      const views = page.locator("[data-corner]:visible");
      await expect(views).toHaveCount(width < 1024 ? 2 : 4);
      for (const view of await views.all()) {
        const box = (await view.boundingBox())!;
        if (box.width < 359.5) found.push(`${width}-${bar}: ${box.width}`);
      }
    }
    return found;
  };
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  expect.soft(await narrow(), "the step").toEqual([]);
  await receiveAsOwner(db, "id = $1", [d.id], { set: "damages = '[]'" });
  await page.goto(`/app/recepciones/${d.id}/corregir?paso=5`);
  await expect(
    page.getByText("Desmarque «Sin daños visibles» para marcar daños."),
  ).toBeVisible();
  expect(await narrow(), "the correction").toEqual([]);
});

test("a tablet turned with a part open keeps the part in sight, its pop-up by it", async ({
  browser,
}) => {
  const t = await team("girar");
  const d = await draft(t);
  const page = await as(browser, t.reception, { width: 1024, height: 768 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // Near only on the side the two views do not start with.
  await tap(page, "right_headlight");
  await tiles(page).filter({ hasText: "Opaco" }).click();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(drawn(page, "right_headlight")).toBeVisible();
  await expect
    .poll(async () => {
      const part = (await drawn(page, "right_headlight").boundingBox())!;
      const box = (await editor(page, "right_headlight").boundingBox())!;
      const gap = Math.max(
        box.x - (part.x + part.width),
        part.x - (box.x + box.width),
        box.y - (part.y + part.height),
        part.y - (box.y + box.height),
      );
      return gap > 0 && gap < 30;
    })
    .toBe(true);
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(rows(page)).toHaveText([/Faro derecho\s*Opaco/]);
});

test("a note without its damage stays: the part shows it, «Cancelar» leaves it, and a damage takes it", async ({
  browser,
}) => {
  const t = await team("suelta");
  const d = await draft(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // Typed in the list before the scripts, with no damage chosen.
  const field = page.locator('[name="note_hood"]');
  await field.evaluate((f: HTMLInputElement) => {
    f.value = "Junto a la insignia";
  });
  const note = page.getByRole("textbox", { name: /^Nota/ });
  await tap(page, "hood");
  await expect(note).toHaveValue("Junto a la insignia");
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(field).toHaveValue("Junto a la insignia");
  // Chosen, then taken back.
  await tap(page, "hood");
  await tiles(page).filter({ hasText: "Golpe" }).click();
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("Junto a la insignia");
  // «Atrás» with it: kept on the step, never dropped in silence.
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(
    page.getByRole("group", { name: "Capó", exact: true }),
  ).toHaveAccessibleDescription("Capó: elija qué daño tiene, o borre la nota.");
  await expect(page).toHaveURL(/&paso=5$/);
  await expect(field).toHaveValue("Junto a la insignia");
  await tap(page, "hood");
  await tiles(page).filter({ hasText: "Rayón" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(rows(page)).toHaveText([/Capó\s*Rayón · Junto a la insignia/]);
});

test("after a tap closes a part, no ring nor name stays on it, and what was pressed keeps the focus; the keyboard goes back to the part, with its name", async ({
  browser,
}) => {
  const t = await team("foco");
  const d = await draft(t);
  const page = await as(browser, t.reception, COMPUTER);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const name = page.locator("[data-name]");
  const note = page.getByRole("textbox", { name: /^Nota/ });
  await tap(page, "hood");
  await tiles(page).filter({ hasText: "Golpe" }).click();
  await note.fill("Al frente");
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(page.locator('[data-part="hood"]')).toBeFocused();
  await page.mouse.move(2, 2);
  await expect(name).toHaveCount(0);
  // «Ver el otro lado» with a part open, on a tablet: the pop-up goes, and the button keeps the focus and the side it turned to.
  await page.setViewportSize({ width: 768, height: 1024 });
  await tap(page, "hood");
  await note.fill("Al frente, abajo");
  await otherSide(page).click();
  await expect(editor(page, "hood")).toHaveCount(0);
  await expect(page.locator('[data-corner="front_right"]')).toBeVisible();
  await expect(otherSide(page)).toBeFocused();
  await page.setViewportSize(COMPUTER);
  // By keyboard: Escape gives the part its ring and its name.
  await tap(page, "hood");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-part="hood"]')).toBeFocused();
  await expect(name.first()).toHaveText("Capó");
  // Made narrow with another part open: its sheet has the focus, not the part before.
  await tap(page, "roof");
  await tiles(page).filter({ hasText: "Rayón" }).click();
  await note.fill("Junto a la antena");
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(note).toHaveValue("Junto a la antena");
  await expect(editor(page, "roof").locator(":focus")).toHaveCount(1);
  await page.waitForTimeout(100);
  await expect(editor(page, "roof").locator(":focus")).toHaveCount(1);
});

for (const [name, viewport] of [
  ["a tablet", { width: 768, height: 1024 }],
  ["a computer", COMPUTER],
] as const)
  test(`on ${name}, a row of «Marcados» pressed while another part is open opens its own part, and keeps what the other had`, async ({
    browser,
  }) => {
    const t = await team("fila");
    const d = await draft(t);
    const page = await as(browser, t.reception, viewport);
    await page.goto(stepUrl(d.id));
    await expect(running(page)).toBeVisible();
    const row = marked(page).getByRole("button", {
      name: "Cambiar Capó: golpe",
    });
    await tap(page, "hood");
    await tiles(page).filter({ hasText: "Golpe" }).click();
    await page.getByRole("button", { name: "Listo" }).click();
    await tap(page, "roof");
    await expect(editor(page, "roof")).toBeVisible();
    await tiles(page).filter({ hasText: "Rayón" }).click();
    await row.click();
    // Radix answers a press outside after its click: a moment for it.
    await page.waitForTimeout(300);
    await expect(editor(page, "hood")).toBeVisible();
    await expect(editor(page, "roof")).toHaveCount(0);
    const both = [/Capó\s*Golpe/, /Techo\s*Rayón/];
    await expect(rows(page)).toHaveText(both);
    // The open part's own row closes it, keeping what was chosen: only the part on the drawing gives it back.
    await tiles(page).filter({ hasText: "Óxido" }).click();
    await marked(page)
      .getByRole("button", { name: /^Cambiar Capó:/ })
      .click();
    await page.waitForTimeout(300);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(rows(page)).toHaveText([
      /Capó\s*Golpe y óxido/,
      /Techo\s*Rayón/,
    ]);
  });

test("a part's pop-up is whole on the screen: opened from its row with the drawing out of sight, and on a phone turned on its side", async ({
  browser,
}) => {
  const t = await team("entera");
  const d = await draft(t);
  const page = await as(browser, t.reception, { width: 1440, height: 700 });
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  const whole = (zone: string) =>
    expect
      .poll(async () => {
        // As the phone turns, its sheet gives way to the pop-up, never as wide as the screen: none for an instant.
        const box = await editor(page, zone).boundingBox();
        const { width, height } = page.viewportSize()!;
        if (!box || box.width >= width) return false;
        return box.y >= 0 && box.y + box.height <= height;
      })
      .toBe(true);
  await tap(page, "hood");
  await tiles(page).filter({ hasText: "Golpe" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(drawn(page, "hood")).not.toBeInViewport();
  await marked(page)
    .getByRole("button", { name: "Cambiar Capó: golpe" })
    .click();
  await whole("hood");
  await expect(drawn(page, "hood")).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await tap(page, "left_rear_wheel");
  await page.setViewportSize({ width: 844, height: 390 });
  await whole("left_rear_wheel");
  await expect(drawn(page, "left_rear_wheel")).toBeInViewport();
  // Each part over the step's buttons, which are fixed at the foot there.
  for (const zone of ["left_mirror", "left_headlight", "hood"]) {
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await tap(page, zone);
    await expect(editor(page, zone)).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect
      .poll(async () => {
        const part = (await drawn(page, zone).boundingBox())!;
        const bar = (await page.locator("[data-action-bar]").boundingBox())!;
        return part.y >= 0 && part.y + part.height <= bar.y;
      }, zone)
      .toBe(true);
    await whole(zone);
  }
  // What does not fit scrolls inside it, down to «Listo».
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(editor(page, "hood")).toHaveCount(0);
});

test("the side «Ver el otro lado» brings is tapped once it stands still: its first frame, 2 rem off, may last on a busy phone", async ({
  browser,
}) => {
  const t = await team("quieta");
  const d = await draft(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // Held on its first frame a second, as CI's phone held it.
  const held = await page.addStyleTag({
    content: "[data-corner] { animation-play-state: paused !important }",
  });
  await held.evaluate((style) => {
    setTimeout(() => style.parentNode?.removeChild(style), 1000);
  });
  await tap(page, "left_rear_wheel");
  await expect(editor(page, "left_rear_wheel")).toBeVisible();
});

test("a part closed as it opens leaves nothing over the drawing: the next tap opens its own", async ({
  browser,
}) => {
  const t = await team("pronto");
  const d = await draft(t);
  const page = await as(browser, t.reception, COMPUTER);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // Closed before the browser says its entrance began, as on a busy computer: here it never says it.
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--duration-base", "20s");
    addEventListener("animationstart", (e) => e.stopPropagation(), true);
  });
  await tap(page, "trunk");
  await expect(editor(page, "trunk")).toBeVisible();
  await page.keyboard.press("Escape");
  await tap(page, "rear");
  await expect(editor(page, "rear")).toBeVisible();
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
  // A part refused: its toast goes once the part is answered.
  const lid = page.getByRole("group", { name: "Maletero", exact: true });
  await page.locator('[name="note_trunk"]').evaluate((f: HTMLInputElement) => {
    f.value = "Junto al logo";
  });
  await page.getByRole("button", { name: "Guardar corrección" }).click();
  const refusal = toast(
    page,
    "alert",
    "Maletero: elija qué daño tiene, o borre la nota.",
  );
  await expect(refusal).toBeVisible();
  await lid.getByRole("textbox").fill("");
  await expect(refusal).toHaveCount(0);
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

test("only the chosen type's drawing is loaded in the step, and none on the reception's page nor on the link: they come drawn", async ({
  browser,
}) => {
  expect(new Set(Object.values(DRAWN_BY)).size).toBe(10);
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

test("a part refused opens its list at the problem, and the toast names the part", async ({
  browser,
}) => {
  const t = await team("rechazo");
  const d = await draft(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id));
  await expect(running(page)).toBeVisible();
  // A note left without its damage, as a draft kept by the page of before DANOS3 comes back.
  for (const zone of ["hood", "trunk"])
    await page
      .locator(`[name="note_${zone}"]`)
      .evaluate((f: HTMLInputElement) => {
        f.value = "Junto a la insignia";
      });
  await tap(page, "roof");
  await tiles(page).filter({ hasText: "Golpe" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  await next(page);
  const text = "Capó: elija qué daño tiene, o borre la nota.";
  await expect(toast(page, "alert", text)).toBeVisible();
  const hood = page.getByRole("group", { name: "Capó", exact: true });
  await expect(hood).toBeVisible();
  await expect(hood).toHaveAccessibleDescription(text);
  // The toast stays while the part it names waits, and goes with it.
  const lid = page.getByRole("group", { name: "Maletero", exact: true });
  await expect(lid).toHaveAccessibleDescription(
    /Maletero: elija qué daño tiene, o borre la nota\.$/,
  );
  await lid.getByRole("textbox").fill("");
  await expect(lid).not.toHaveAccessibleDescription(/elija/);
  await expect(toast(page, "alert", text)).toBeVisible();
  // Answered, on the drawing or in the list, it goes; the list stays under the finger until it is closed or the step is sent.
  await tap(page, "hood");
  await tiles(page).filter({ hasText: "Golpe" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(hood).toHaveAccessibleDescription("");
  await expect(toast(page, "alert", text)).toHaveCount(0);
  await expect(hood).toBeVisible();
  await next(page);
  await expect(hood).toHaveAccessibleDescription(text);
  const note = hood.getByRole("textbox");
  await note.evaluate((f: HTMLInputElement) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "x".repeat(201));
    f.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  const long = page.getByText(/^Lo que pegó no cabe/);
  await expect(long).toBeVisible();
  await note.press("End");
  await note.pressSequentially(".");
  await expect(long).toHaveCount(0);
  await expect(hood).toHaveAccessibleDescription("");
  await expect(note).toBeFocused();
  await note.press("Backspace");
  await hood.locator("label").filter({ hasText: "Rayón" }).click();
  await expect(hood).toBeVisible();
  // Closed by the person, it stays closed; refused again, it opens again.
  await hood.locator("label").filter({ hasText: "Rayón" }).click();
  await page.getByText("Marcar en una lista").click();
  await expect(hood).toBeHidden();
  await next(page);
  await expect(hood).toBeVisible();
  await hood.locator("label").filter({ hasText: "Rayón" }).click();
  await next(page);
  await expect(page).toHaveURL(STEP_6);
  expect((await saved(d.id)).damages).toEqual([
    { zone: "hood", kinds: ["scratch"], note: "Junto a la insignia" },
    { zone: "roof", kinds: ["dent"] },
  ]);
});

test("a drawing still on its way holds no one: «Sin daños visibles» and the list save the step", async ({
  browser,
}) => {
  const t = await team("camino");
  const d = await draft(t, "suv");
  const first = await as(browser, t.reception);
  const page = await as(browser, first);
  const own = await fileOf(first, "suv", stepUrl(d.id));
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
  const first = await as(browser, t.reception);
  const page = await as(browser, first);
  const own = await fileOf(first, "suv", stepUrl(d.id));
  const log: string[] = [];
  const t0 = Date.now();
  const note = (x: string) => log.push(`${Date.now() - t0} ${x}`);
  (globalThis as any).__log = log;
  page.on("console", (m) => note(`console ${m.type()} ${m.text().slice(0, 300)}`));
  page.on("request", (r) => note(`request ${r.resourceType()} ${r.url().slice(0, 140)}`));
  page.on("requestfailed", (r) => note(`failed ${r.url().slice(0, 140)}`));
  page.on("requestfinished", (r) => own(new URL(r.url())) && note(`FINISHED ${r.url().slice(0, 140)}`));
  page.on("framenavigated", (f) => note(`navigated ${f.url()}`));
  await page.route(own, (r) => {
    note("route aborts");
    return r.abort();
  });
  await page.goto(stepUrl(d.id));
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
