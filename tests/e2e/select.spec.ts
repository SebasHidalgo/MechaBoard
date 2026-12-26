import { expect, test, type Locator, type Page } from "@playwright/test";
import { choose, expectReachable } from "../support/select";

// The one select and the year picker, on the living guide (docs/forms.md, "One select").

const open = async (page: Page) => {
  await page.goto("/design#listas");
  // Hydrated: the guide's skin replaces the native select.
  await expect(
    page.getByRole("combobox", { name: /^Combustible/ }),
  ).toHaveJSProperty("tagName", "BUTTON");
};
const native = (page: Page, name: string) =>
  page.locator(`#d-listas select[name=${name}]`);

// A busy phone's late frame: held from here on, and drawn when the test says.
type Held = Window & { late?: FrameRequestCallback[] };
const holdFrames = (page: Page) =>
  page.evaluate(() => {
    const w = window as Held;
    w.late = [];
    window.requestAnimationFrame = (cb) => w.late!.push(cb);
  });
const drawFrames = (page: Page) =>
  page.evaluate(() => {
    for (const cb of (window as Held).late!.splice(0)) cb(performance.now());
  });

test.describe("with scripts", () => {
  test.beforeEach(async ({ page }) => open(page));

  // F2-F3: where the list shows is where a person taps, clicks or reads it; nothing clips or covers it.
  for (const how of ["pointer", "keyboard"] as const)
    test(`every kind of select opens and picks by ${how}`, async ({ page }) => {
      await choose(page, /^Combustible/, "Híbrido", how);
      await expect(native(page, "fuel")).toHaveValue("hybrid");
      await choose(page, "Cantón", "Escazú", how);
      await choose(page, "Tipo de vehículo", /^Pickup/, how);
      await choose(page, /^Color/, "Rojo", how);
      await choose(page, "Marca", "Toyota", how);
      await choose(page, "Modelo", "Hilux", how);
      await expect(page.locator("#d-listas input[name=model]")).toHaveValue(
        "Hilux",
      );
      await page.goto("/#demo");
      await choose(page, "Mecánicos en el taller", "1 a 2", how);
      await expect(page.locator("select[name=mecanicos]")).not.toHaveValue("");
    });

  test("a short list: named, opened and picked by keyboard; the focus moves on", async ({
    page,
  }) => {
    const fuel = page.getByRole("combobox", { name: /^Combustible/ });
    await expect(fuel).toHaveText("Elija el combustible");
    await expect(native(page, "fuel")).toHaveValue("");
    await fuel.focus();
    await page.keyboard.press("Enter");
    const list = page.getByRole("listbox", { name: /^Combustible/ });
    await expect(list.getByRole("option")).toHaveText([
      "Gasolina",
      "Diésel",
      "Híbrido",
      "Eléctrico",
      "Gas (GLP)",
    ]);
    await page.keyboard.press("ArrowDown");
    await expect(list.getByRole("option", { name: "Diésel" })).toHaveAttribute(
      "data-active",
      "true",
    );
    await page.keyboard.press("Enter");
    await expect(list).toBeHidden();
    await expect(fuel).toHaveText("Diésel");
    await expect(native(page, "fuel")).toHaveValue("diesel");
    await expect(page.getByRole("combobox", { name: "Cantón" })).toBeFocused();
  });

  // F2-F5: a busy phone draws the frame after a choice late; by then the person may be typing elsewhere (CI's lost invitation).
  test("the focus moves on after a choice only if the person has not moved on first", async ({
    page,
  }) => {
    const fuel = page.getByRole("combobox", { name: /^Combustible/ });
    await fuel.click();
    const list = page.getByRole("listbox", { name: /^Combustible/ });
    await expect(list).toBeVisible();
    await holdFrames(page);
    await list.getByRole("option", { name: "Diésel" }).click();
    // Playwright's fill in its two steps, the late frame between them: a tap on the field, then typing.
    const name = page.getByLabel("Nombre del cliente");
    await name.evaluate((el: HTMLInputElement) => el.focus());
    await drawFrames(page);
    await page.keyboard.insertText("Ana Mora");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("Ana Mora");
    await expect(native(page, "fuel")).toHaveValue("diesel");
  });

  // F2-M: CI's lost tap, a person who scrolled on in that late frame was taken back to the field after the choice.
  test("a late focus never takes back a person who scrolled past the field", async ({
    page,
  }) => {
    const fuel = page.getByRole("combobox", { name: /^Combustible/ });
    await fuel.click();
    const list = page.getByRole("listbox", { name: /^Combustible/ });
    await expect(list).toBeVisible();
    await holdFrames(page);
    await list.getByRole("option", { name: "Diésel" }).click();
    const there = await fuel.evaluate((el) => {
      const { bottom } = el.getBoundingClientRect();
      scrollBy({ top: -(innerHeight - bottom) - 600, behavior: "instant" });
      return scrollY;
    });
    await expect(fuel).not.toBeInViewport();
    await drawFrames(page);
    expect(await page.evaluate(() => scrollY)).toBe(there);
    await expect(fuel).toBeFocused();
    await expect(native(page, "fuel")).toHaveValue("diesel");
  });

  // DANOS3, the review of the fix above: scrolled a little, the field still in sight and the next one not.
  test("a late focus never moves the page of a person who scrolled a little: the next field takes it where it is", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fuel = page.getByRole("combobox", { name: /^Combustible/ });
    await fuel.click();
    const list = page.getByRole("listbox", { name: /^Combustible/ });
    await expect(list).toBeVisible();
    await holdFrames(page);
    await list.getByRole("option", { name: "Diésel" }).click();
    const there = await fuel.evaluate((el) => {
      const { bottom } = el.getBoundingClientRect();
      scrollBy({ top: bottom - innerHeight, behavior: "instant" });
      return scrollY;
    });
    const next = page.getByRole("combobox", { name: "Cantón" });
    await expect(fuel).toBeInViewport();
    await expect(next).not.toBeInViewport();
    await drawFrames(page);
    expect(await page.evaluate(() => scrollY)).toBe(there);
    await expect(next).toBeFocused();
  });

  test("the keys: Alt+↓, Home, End, typing a letter, Escape, and clearing", async ({
    page,
  }) => {
    const fuel = page.getByRole("combobox", { name: /^Combustible/ });
    const list = page.getByRole("listbox", { name: /^Combustible/ });
    const active = list.locator("[data-active]");
    await fuel.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(fuel).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("End");
    await expect(active).toHaveText("Gas (GLP)");
    await page.keyboard.press("Home");
    await expect(active).toHaveText("Gasolina");
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(fuel).toHaveText("Elija el combustible");

    await page.keyboard.press("e");
    await expect(active).toHaveText("Eléctrico");
    await page.keyboard.press("Space");
    await expect(fuel).toHaveText("Eléctrico");

    await fuel.focus();
    await page.keyboard.press("Backspace");
    await expect(fuel).toHaveText("Elija el combustible");
    await expect(native(page, "fuel")).toHaveValue("");

    await fuel.click();
    await list.getByRole("option", { name: "Híbrido" }).click();
    await page.getByRole("button", { name: "Quitar Híbrido" }).click();
    await expect(native(page, "fuel")).toHaveValue("");
    await expect(fuel).toBeFocused();

    // Past the 600 ms that join letters, the same letter again goes on to the next that starts so, and round.
    await page.waitForTimeout(700);
    await page.keyboard.press("g");
    await expect(active).toHaveText("Gasolina");
    await page.keyboard.press("g");
    await expect(active).toHaveText("Gas (GLP)");
    await page.keyboard.press("g");
    await expect(active).toHaveText("Gasolina");
  });

  test("a long list filters as one types; what fits no option goes back", async ({
    page,
  }) => {
    const canton = page.getByRole("combobox", { name: "Cantón" });
    await expect(canton).toHaveJSProperty("tagName", "INPUT");
    await expect(canton).toHaveAttribute("placeholder", "Elija el cantón");
    await canton.fill("escaz");
    const list = page.getByRole("listbox", { name: "Cantón" });
    await expect(list.getByRole("option")).toHaveText(["Escazú"]);
    await page.keyboard.press("Enter");
    await expect(canton).toHaveValue("Escazú");
    await expect(native(page, "canton")).toHaveValue("102");

    await canton.fill("zzz");
    await expect(list).toBeHidden();
    await canton.blur();
    await expect(canton).toHaveValue("Escazú");
    await expect(native(page, "canton")).toHaveValue("102");
  });

  // F2-F4: a 360 × 640 phone with its keyboard open leaves 360 px; a sheet locks the page, so only the sheet can bring the field up.
  test("in a sheet that locks the page, with the keyboard open, the list still shows a few options", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 360 });
    const canton = page.getByRole("combobox", { name: "Cantón" });
    await canton.evaluate((field) => {
      const sheet = field.closest<HTMLElement>("#d-listas")!;
      Object.assign(sheet.style, {
        position: "fixed",
        inset: "auto 0 0 0",
        maxHeight: "calc(100svh - 2rem)",
        overflowY: "auto",
        background: "white",
      });
      document.body.style.overflow = "hidden";
      // Where the browser leaves a field it focuses for the keyboard: mid-window.
      const r = field.getBoundingClientRect();
      sheet.scrollTop += r.top + r.height / 2 - innerHeight / 2;
    });
    await canton.click();
    const list = page.getByRole("listbox", { name: "Cantón" });
    await expect(list).toBeVisible();
    const room = await list.evaluate((l) => {
      const r = l.getBoundingClientRect();
      return { height: r.height, top: r.top, bottom: r.bottom };
    });
    expect(room.height, "the list's height").toBeGreaterThanOrEqual(160);
    expect(room.top).toBeGreaterThanOrEqual(0);
    expect(room.bottom).toBeLessThanOrEqual(360);
    await expectReachable(list.getByRole("option").nth(2));
  });

  test("the type: the common ones first, «Más tipos» the rest by group, typing finds any", async ({
    page,
  }) => {
    const type = page.getByRole("combobox", { name: "Tipo de vehículo" });
    const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
    await type.focus();
    await page.keyboard.press("Enter");
    await expect(
      list.getByRole("group", { name: "Más comunes" }),
    ).toBeVisible();
    await expect(list.getByRole("option")).toHaveText([
      "Automóvil (sedán o hatchback)",
      "SUV o todoterreno",
      "Pickup",
      "Motocicleta",
      "Más tipos",
    ]);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    for (const group of ["Carga", "Pasajeros", "Otros"])
      await expect(list.getByRole("group", { name: group })).toBeVisible();
    await expect(list.locator("[data-active]")).toHaveText("Panel o furgoneta");
    await page.keyboard.press("Escape");

    await page.keyboard.type("cab");
    await expect(list.locator("[data-active]")).toHaveText(
      "Cabezal (jala un semirremolque)",
    );
    await page.keyboard.press("Enter");
    await expect(type).toHaveText("Cabezal (jala un semirremolque)");
    await expect(native(page, "type")).toHaveValue("tractor_unit");

    // Opened again on a choice among «Más tipos»: the list opens up, on it.
    await type.click();
    await expect(list.locator("[data-active]")).toHaveText(
      "Cabezal (jala un semirremolque)",
    );
    await expect(list.getByRole("group", { name: "Carga" })).toBeVisible();
  });

  test("the model waits for the make, and a new make clears it", async ({
    page,
  }) => {
    const make = page.getByRole("combobox", { name: "Marca" });
    const model = page.getByRole("combobox", { name: "Modelo" });
    await expect(model).toBeDisabled();
    await expect(model).toHaveAttribute(
      "placeholder",
      "Primero elija la marca",
    );

    await make.fill("toy");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(make).toHaveValue("Toyota");
    await expect(model).toBeEnabled();
    await expect(model).toBeFocused();
    await model.fill("hi");
    await page
      .getByRole("listbox", { name: "Modelo" })
      .getByRole("option", { name: "Hilux" })
      .click();
    await expect(model).toHaveValue("Hilux");

    await make.fill("nis");
    await page.getByRole("option", { name: "Nissan" }).click();
    await expect(model).toHaveValue("");
    await page.getByRole("button", { name: "Quitar Nissan" }).click();
    await expect(make).toHaveValue("");
    await expect(model).toBeDisabled();
  });

  test("the year: a dozen at a time, by keyboard, typed too", async ({
    page,
  }) => {
    const year = page.getByRole("textbox", { name: "Año" });
    const button = page.getByRole("button", { name: "Elegir el año" });
    await button.click();
    const dialog = page.getByRole("dialog", { name: "Elegir el año" });
    await expect(dialog.getByRole("group")).toHaveAccessibleName(
      "De 2016 a 2027",
    );
    await expect(dialog.getByRole("button", { name: "2026" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("PageUp");
    await expect(dialog.getByRole("button", { name: "2013" })).toBeFocused();
    await expect(dialog.getByRole("group")).toHaveAccessibleName(
      "De 2004 a 2015",
    );
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(year).toHaveValue("2013");
    await expect(
      page.getByRole("combobox", { name: "Forma de pago" }),
    ).toBeFocused();

    await year.fill("1951");
    await button.click();
    await expect(dialog.getByRole("button", { name: "1951" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // The years before the first are blank space, not buttons.
    await expect(dialog.getByRole("group").getByRole("button")).toHaveText([
      "1950",
      "1951",
      "1952",
      "1953",
      "1954",
      "1955",
    ]);
    await expect(
      dialog.getByRole("button", { name: "Años anteriores" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(year).toBeFocused();
  });

  test("the year's paging by keyboard keeps the focus on its button, so Enter pages again; at the last page the focus goes to the years (F2-H3)", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Elegir el año" }).click();
    const dialog = page.getByRole("dialog", { name: "Elegir el año" });
    const years = dialog.getByRole("group");
    const before = dialog.getByRole("button", { name: "Años anteriores" });
    const after = dialog.getByRole("button", { name: "Años siguientes" });
    await before.focus();
    await page.keyboard.press("Enter");
    await expect(years).toHaveAccessibleName("De 2004 a 2015");
    await expect(before).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(years).toHaveAccessibleName("De 1992 a 2003");
    await expect(before).toBeFocused();
    await after.focus();
    await page.keyboard.press(" ");
    await expect(years).toHaveAccessibleName("De 2004 a 2015");
    await expect(after).toBeFocused();
    // The first page disables «Años anteriores»: the focus is not left on a disabled button.
    for (const range of [
      "De 1992 a 2003",
      "De 1980 a 1991",
      "De 1968 a 1979",
      "De 1956 a 1967",
    ]) {
      await before.focus();
      await page.keyboard.press("Enter");
      await expect(years).toHaveAccessibleName(range);
    }
    await before.focus();
    await page.keyboard.press("Enter");
    await expect(years).toHaveAccessibleName("De 1950 a 1955");
    await expect(before).toBeDisabled();
    await expect(years.locator(":focus")).toHaveCount(1);
  });

  // Safari focuses no button it taps: a press that moved the focus out would close the picker before the tap.
  test("the year by pointer: a press keeps the focus where it is, and the tap pages, picks or closes", async ({
    page,
  }) => {
    const year = page.getByRole("textbox", { name: "Año" });
    const button = page.getByRole("button", { name: "Elegir el año" });
    const dialog = page.getByRole("dialog", { name: "Elegir el año" });
    const press = async (target: Locator, focused: Locator) => {
      await target.hover();
      await page.mouse.down();
      await expect(focused).toBeFocused();
      await page.mouse.up();
    };
    await button.click();
    const from = dialog.getByRole("button", { name: "2026" });
    await expect(from).toBeFocused();
    await press(dialog.getByRole("button", { name: "Años anteriores" }), from);
    const at = dialog.getByRole("button", { name: "2015" });
    await expect(at).toBeFocused();
    await press(dialog.getByRole("button", { name: "2010" }), at);
    await expect(dialog).toBeHidden();
    await expect(year).toHaveValue("2010");

    await button.click();
    const chosen = dialog.getByRole("button", { name: "2010" });
    await expect(chosen).toBeFocused();
    await press(button, chosen);
    await expect(dialog).toBeHidden();
    await expect(year).toBeFocused();
  });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("each list is the browser's own select, empty, with its groups; the year a number", async ({
    page,
  }) => {
    await page.goto("/design#listas");
    const fuel = page.getByRole("combobox", { name: /^Combustible/ });
    await expect(fuel).toHaveJSProperty("tagName", "SELECT");
    await expect(fuel).toHaveValue("");
    await expect(fuel.locator("option:checked")).toHaveText(
      "Elija el combustible",
    );
    await expect(
      page.locator("#d-listas select[name=type] optgroup"),
    ).toHaveCount(4);
    await expect(page.getByRole("spinbutton", { name: "Año" })).toHaveAttribute(
      "min",
      "1950",
    );
    // The make too, its list the type's through «Ver marcas» (F2-H): no field of suggestions.
    const make = page.getByRole("combobox", { name: "Marca" });
    await expect(make).toHaveJSProperty("tagName", "SELECT");
    await expect(make).not.toHaveAttribute("list");
  });
});

test("a select focused before the scripts hands the focus to its skin when they run", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/_next/static/chunks/**/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/design#listas", { waitUntil: "domcontentloaded" });
  await native(page, "fuel").focus();
  await expect(native(page, "fuel")).toBeFocused();
  release();
  const fuel = page.getByRole("combobox", { name: /^Combustible/ });
  await expect(fuel).toHaveJSProperty("tagName", "BUTTON");
  await expect(fuel).toBeFocused();
});
