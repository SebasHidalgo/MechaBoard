import { expect, type Page } from "@playwright/test";
import {
  addDays,
  dayLabel,
  dayShown,
  monthTitle,
} from "../../src/lib/calendar";

// The promise's date and time on step 8 (F2-H2): tapped on the calendar and the clock, or typed.

/** That many days from today in Costa Rica, YYYY-MM-DD. */
export const crDayIn = (days: number) =>
  addDays(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Costa_Rica",
    }).format(new Date()),
    days,
  );

export const dateField = (page: Page) =>
  page.getByRole("textbox", { name: "Fecha" });
export const timeField = (page: Page) =>
  page.getByRole("textbox", { name: "Hora" });

// The typed fields arrive with the scripts; the browser's own date field reads as a textbox too.
const hydrated = (page: Page) =>
  expect(dateField(page)).toHaveAttribute("type", "text");

/** Opens the calendar, turns to the day's month and taps the day. */
export async function pickDay(page: Page, day: string) {
  await hydrated(page);
  await page.getByRole("button", { name: "Elegir en el calendario" }).click();
  const box = page.getByRole("dialog", { name: "Elegir la fecha" });
  while (!(await box.getByRole("group", { name: monthTitle(day) }).count()))
    await box.getByRole("button", { name: "Mes siguiente" }).click();
  await box
    .getByRole("button", { name: new RegExp(`^${dayLabel(day)}`) })
    .click();
  await expect(dateField(page)).toHaveValue(dayShown(day));
}

/** Opens the clock, taps the hour, the minutes and a. m. or p. m., then «Listo». */
export async function pickTime(
  page: Page,
  hour: number,
  minutes: "00" | "15" | "30" | "45",
  half: "a. m." | "p. m.",
) {
  await hydrated(page);
  await page.getByRole("button", { name: "Elegir en el reloj" }).click();
  const box = page.getByRole("dialog", { name: "Elegir la hora" });
  const tap = (group: string, name: string) =>
    box
      .getByRole("group", { name: group, exact: true })
      .getByRole("button", { name, exact: true })
      .click();
  await tap("Hora", String(hour));
  await tap("Minutos", minutes);
  await tap("a. m. o p. m.", half);
  await box.getByRole("button", { name: "Listo" }).click();
  await expect(box).toBeHidden();
}

/** The promise typed, tomorrow at 10:00 a. m. unless told: for a test about something else. */
export async function typePromise(page: Page, days = 1, time = "10:00 a. m.") {
  await hydrated(page);
  await dateField(page).fill(dayShown(crDayIn(days)));
  await timeField(page).fill(time);
}
