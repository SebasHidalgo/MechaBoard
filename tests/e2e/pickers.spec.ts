import { expect, test as base, type Page } from "@playwright/test";
import {
  addDays,
  addMonths,
  dayLabel,
  dayShown,
  firstOfMonth,
  monthTitle,
  weekdayIndex,
} from "../../src/lib/calendar";
import { oneDay } from "../support/test";

// The date and time pickers on the living guide, the browser in English (docs/forms.md, "Dates and times", F2-H2).

const test = base.extend<{ oneDay: void }>({ oneDay });

test.use({ locale: "en-US", timezoneId: "America/New_York" });

// Costa Rica's day as each test starts, not as the worker did; the page's own is the same day (oneDay).
let today = "";
test.beforeEach(() => {
  today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Costa_Rica",
  }).format(new Date());
});

const open = async (page: Page) => {
  await page.goto("/design#fecha-y-hora");
  // Hydrated: the typed field replaces the browser's own, which reads as a textbox too.
  await expect(page.getByRole("textbox", { name: "Fecha" })).toHaveAttribute(
    "type",
    "text",
  );
};
const date = (page: Page) => page.getByRole("textbox", { name: "Fecha" });
const time = (page: Page) => page.getByRole("textbox", { name: "Hora" });
const calendar = (page: Page) =>
  page.getByRole("dialog", { name: "Elegir la fecha" });
const clock = (page: Page) =>
  page.getByRole("dialog", { name: "Elegir la hora" });
const day = (page: Page, d: string) =>
  calendar(page).getByRole("button", {
    name: d === today ? `${dayLabel(d)}, hoy` : dayLabel(d),
    exact: true,
  });
const inGroup = (page: Page, group: string, name: string) =>
  clock(page)
    .getByRole("group", { name: group, exact: true })
    .getByRole("button", { name, exact: true });

test.describe("with scripts", () => {
  test("the date by tap: this month in Spanish, today marked, the past disabled, in the top layer", async ({
    page,
  }) => {
    await open(page);
    expect(await page.evaluate(() => navigator.language)).toBe("en-US");
    await page.getByRole("button", { name: "Elegir en el calendario" }).click();
    const box = calendar(page);
    await expect(box).toBeVisible();
    expect(await box.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    await expect(box.getByRole("group")).toHaveAccessibleName(
      monthTitle(today),
    );
    await expect(box.getByText("mié", { exact: true })).toBeVisible();
    await expect(day(page, today)).toBeFocused();
    await expect(day(page, today)).toHaveAttribute("aria-current", "date");
    await expect(
      box.getByRole("button", { name: "Mes anterior" }),
    ).toBeDisabled();
    const yesterday = addDays(today, -1);
    if (firstOfMonth(yesterday) === firstOfMonth(today))
      await expect(day(page, yesterday)).toBeDisabled();

    const later = addDays(today, 2);
    if (firstOfMonth(later) !== firstOfMonth(today)) {
      const turn = box.getByRole("button", { name: "Mes siguiente" });
      await turn.focus();
      await page.keyboard.press("Enter");
      // Turning the month keeps the focus on its button.
      await expect(turn).toBeFocused();
    }
    await day(page, later).click();
    await expect(box).toBeHidden();
    await expect(date(page)).toHaveValue(dayShown(later));
    await expect(
      page.getByText(dayLabel(later), { exact: true }),
    ).toBeVisible();
    await expect(time(page)).toBeFocused();
  });

  test("the date by keyboard: arrows, Page Up/Down, Home/End, Enter and Escape", async ({
    page,
  }) => {
    await open(page);
    await date(page).focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(day(page, today)).toBeFocused();
    // Before today the focus stays on today.
    await page.keyboard.press("ArrowLeft");
    await expect(day(page, today)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(day(page, addDays(today, 7))).toBeFocused();
    await page.keyboard.press("PageDown");
    const next = addMonths(addDays(today, 7), 1);
    await expect(day(page, next)).toBeFocused();
    await expect(calendar(page).getByRole("group")).toHaveAccessibleName(
      monthTitle(next),
    );
    await page.keyboard.press("End");
    const sunday = addDays(next, 6 - weekdayIndex(next));
    await expect(day(page, sunday)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(calendar(page)).toBeHidden();
    await expect(date(page)).toHaveValue(dayShown(sunday));

    await date(page).focus();
    await page.getByRole("button", { name: "Elegir en el calendario" }).click();
    await expect(day(page, sunday)).toHaveAttribute("aria-pressed", "true");
    await expect(day(page, sunday)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(calendar(page)).toBeHidden();
    await expect(date(page)).toBeFocused();
  });

  test("a typed date: read as written, or said at its field", async ({
    page,
  }) => {
    await open(page);
    const field = date(page);
    await field.fill(dayShown(addDays(today, -1)));
    await field.blur();
    await expect(page.getByText("Esa fecha ya pasó.")).toBeVisible();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await field.fill("31/02/2027");
    // Typing clears it; leaving the field says it again.
    await expect(page.getByText("Esa fecha ya pasó.")).toBeHidden();
    await field.blur();
    await expect(
      page.getByText(
        "Escriba la fecha como 17/12/2026, o elíjala en el calendario.",
      ),
    ).toBeVisible();
    const tomorrow = addDays(today, 1);
    await field.fill(dayShown(tomorrow).replaceAll("/", ""));
    await field.blur();
    await expect(field).toHaveValue(dayShown(tomorrow));
    await expect(field).not.toHaveAttribute("aria-invalid");
  });

  test("the time by tap: hour, minutes and a. m. or p. m.; today, the hours already past disabled", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(`${today}T15:20:00-06:00`));
    await open(page);
    await date(page).fill(dayShown(today));
    await date(page).blur();
    await page.getByRole("button", { name: "Elegir en el reloj" }).click();
    const box = clock(page);
    await expect(box).toBeVisible();
    expect(await box.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    // 3:20 p. m.: no morning left, nor noon, 1 or 2.
    await expect(inGroup(page, "a. m. o p. m.", "a. m.")).toBeDisabled();
    for (const h of ["12", "1", "2"])
      await expect(inGroup(page, "Hora", h)).toBeDisabled();
    // 3 still has 3:30 and 3:45 ahead: the first open hour takes the focus.
    await expect(inGroup(page, "Hora", "3")).toBeFocused();
    await inGroup(page, "Hora", "3").click();
    await inGroup(page, "a. m. o p. m.", "p. m.").click();
    // 3:00 is past: the minutes move to the first ahead.
    await expect(time(page)).toHaveValue("3:30 p. m.");
    await expect(inGroup(page, "Minutos", "00")).toBeDisabled();
    await expect(inGroup(page, "Minutos", "15")).toBeDisabled();
    await expect(inGroup(page, "Minutos", "30")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await inGroup(page, "Minutos", "45").click();
    await expect(time(page)).toHaveValue("3:45 p. m.");
    await box.getByRole("button", { name: "Listo" }).click();
    await expect(box).toBeHidden();

    // Another day: every hour open again.
    await date(page).fill(dayShown(addDays(today, 1)));
    await page.getByRole("button", { name: "Elegir en el reloj" }).click();
    await expect(inGroup(page, "a. m. o p. m.", "a. m.")).toBeEnabled();
    await expect(inGroup(page, "Hora", "1")).toBeEnabled();
    await expect(inGroup(page, "Hora", "3")).toBeFocused();
  });

  test("a day picked in the browser's own field before the scripts counts once they run: today's past hours disabled", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(`${today}T15:20:00-06:00`));
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/_next/static/chunks/**/*.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/design#fecha-y-hora", { waitUntil: "domcontentloaded" });
    await page.locator("#d-date").fill(today);
    release();
    await expect(date(page)).toHaveAttribute("type", "text");
    await expect(date(page)).toHaveValue(dayShown(today));
    await page.getByRole("button", { name: "Elegir en el reloj" }).click();
    await expect(inGroup(page, "a. m. o p. m.", "a. m.")).toBeDisabled();
  });

  test("the time by keyboard and typed: a. m. or p. m. asked for, a time past today said", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(`${today}T15:20:00-06:00`));
    await open(page);
    await time(page).focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(inGroup(page, "Hora", "1")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(inGroup(page, "Hora", "4")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(inGroup(page, "Minutos", "00")).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("ArrowRight");
    await expect(inGroup(page, "a. m. o p. m.", "p. m.")).toBeFocused();
    await page.keyboard.press("Space");
    await expect(time(page)).toHaveValue("4:45 p. m.");
    await page.keyboard.press("Escape");
    await expect(clock(page)).toBeHidden();
    await expect(time(page)).toBeFocused();

    await time(page).fill("4:30");
    await time(page).blur();
    await expect(page.getByText("Escriba si es a. m. o p. m.")).toBeVisible();
    await time(page).fill("16:30");
    await time(page).blur();
    await expect(time(page)).toHaveValue("4:30 p. m.");
    await time(page).fill("2 pm");
    await time(page).blur();
    await expect(page.getByText("Escriba si es a. m. o p. m.")).toBeHidden();
    // Not past until the day is today.
    await expect(
      page.getByText("Esa hora ya pasó: elija una más tarde."),
    ).toBeHidden();
    await date(page).fill(dayShown(today));
    await expect(
      page.getByText("Esa hora ya pasó: elija una más tarde."),
    ).toBeVisible();
    await date(page).fill(dayShown(addDays(today, 1)));
    await expect(
      page.getByText("Esa hora ya pasó: elija una más tarde."),
    ).toBeHidden();
  });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the browser's own date and time fields, no day before today", async ({
    page,
  }) => {
    await page.goto("/design#fecha-y-hora");
    const field = page.locator("#d-date");
    await expect(field).toHaveAttribute("type", "date");
    await expect(field).toHaveAttribute("name", "date");
    await expect(field).toHaveAttribute("min", today);
    await expect(page.locator("#d-time")).toHaveAttribute("type", "time");
    await expect(
      page.getByRole("button", { name: "Elegir en el calendario" }),
    ).toHaveCount(0);
  });
});
