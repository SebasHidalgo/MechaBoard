// A time of day as forms send it, HH:MM on 24 hours, and as Costa Rica says it (F2-H2, docs/forms.md, "Dates and times").

export type Half = "am" | "pm";
/** What is wrong with a typed time: unreadable, a. m. or p. m. missing, or already past today. */
export type TimeProblem = "format" | "ampm" | "early";

/** What a form's time field holds: the browser's own field sends it so, and the time picker too. */
export const HOUR = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
// «4:30 p. m.», «4:30pm», «7.45 am», «16:30», «12 m. d.».
const TYPED =
  /^(\d{1,2})(?:[:.h](\d{2}))?\s*(?:([ap])\.?\s*m\.?|(m)\.?\s*d\.?)?$/i;

const pad = (n: number) => String(n).padStart(2, "0");

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Costa_Rica",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** The hour in Costa Rica, as HH:MM. */
export const crTime = (at: Date) => clock.format(at);

/** A typed time as HH:MM, or why not: 1 to 12 alone could be either half of the day; null when empty. */
export function parseTime(
  text: string,
): { time: string } | { code: "time.ampm" | "time.formato" } | null {
  const t = text.trim();
  if (!t) return null;
  const m = TYPED.exec(t);
  if (!m) return { code: "time.formato" };
  const [, hourText, minuteText, half, noon] = m;
  const h = Number(hourText);
  const min = minuteText ? Number(minuteText) : 0;
  if (min > 59) return { code: "time.formato" };
  if (noon)
    return h === 12 && min === 0 ? { time: "12:00" } : { code: "time.formato" };
  if (half) {
    if (h < 1 || h > 12) return { code: "time.formato" };
    const pm = half.toLowerCase() === "p";
    return { time: `${pad((h % 12) + (pm ? 12 : 0))}:${pad(min)}` };
  }
  if (h > 23) return { code: "time.formato" };
  // A 24-hour clock's own: past 12, midnight's 0, or a leading zero.
  if (h >= 13 || h === 0 || hourText.startsWith("0"))
    return { time: `${pad(h)}:${pad(min)}` };
  return { code: "time.ampm" };
}

/** 4:30 p. m., as the picker writes it; noon is «m. d.». */
export function timeShown(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const half = h === 12 && m === 0 ? "m. d." : h < 12 ? "a. m." : "p. m.";
  return `${h % 12 || 12}:${pad(m)} ${half}`;
}

/** The picker's three parts of HH:MM. */
export function timeParts(hhmm: string) {
  const [h, minute] = hhmm.split(":").map(Number);
  return { hour: h % 12 || 12, minute, half: (h < 12 ? "am" : "pm") as Half };
}

/** HH:MM from the picker's hour (1 to 12), minutes and half of the day. */
export const fromParts = (hour: number, minute: number, half: Half) =>
  `${pad((hour % 12) + (half === "pm" ? 12 : 0))}:${pad(minute)}`;
