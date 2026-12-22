// Days as YYYY-MM-DD for the date picker (F2-H2, docs/forms.md, "Dates and times"): reckoned at noon UTC, so no zone moves one, and named in Spanish whatever the browser's language.

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
/** The week's days from Monday, as Costa Rica's calendars start it. */
export const WEEKDAYS = [
  { short: "lun", long: "lunes" },
  { short: "mar", long: "martes" },
  { short: "mié", long: "miércoles" },
  { short: "jue", long: "jueves" },
  { short: "vie", long: "viernes" },
  { short: "sáb", long: "sábado" },
  { short: "dom", long: "domingo" },
];

/** What is wrong with a typed day: unreadable, before the first allowed or after the last. */
export type DateProblem = "format" | "early" | "late";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// «17/12/2026», «17-12-26», «17.12», «5/1»; digits alone too («17122026», «1712»), a phone's number pad having no «/».
const TYPED =
  /^(?:(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?|(\d{2})(\d{2})(\d{2}|\d{4})?)$/;
const pad = (n: number) => String(n).padStart(2, "0");
const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const parts = (day: string) => day.split("-").map(Number);

/** A day that exists, written YYYY-MM-DD. */
export function realDay(day: string) {
  if (!DAY.test(day)) return false;
  const d = noon(day);
  return !Number.isNaN(d.getTime()) && iso(d) === day;
}

export const addDays = (day: string, n: number) =>
  iso(new Date(noon(day).getTime() + n * 86_400_000));

/** The same day `n` months on, or that month's last when it is shorter. */
export function addMonths(day: string, n: number) {
  const [y, m, d] = parts(day);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0, 12)).getUTCDate();
  return iso(new Date(Date.UTC(y, m - 1 + n, Math.min(d, last), 12)));
}

/** Postgres's `at + interval '12 months'` in UTC: the same moment a year on, or February's last day. */
export function yearOn(at: Date) {
  const until = new Date(at);
  until.setUTCFullYear(until.getUTCFullYear() + 1);
  if (until.getUTCDate() !== at.getUTCDate()) until.setUTCDate(0);
  return until;
}

export const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;

/** A typed day as YYYY-MM-DD, the next one from `today` when the year is left out; null when empty. */
export function parseDay(
  text: string,
  today: string,
): { day: string } | { code: "date.formato" } | null {
  const t = text.trim();
  if (!t) return null;
  const m = TYPED.exec(t);
  if (!m) return { code: "date.formato" };
  const [d, mo] = [Number(m[1] ?? m[4]), Number(m[2] ?? m[5])];
  const year = m[3] ?? m[6];
  const yearOf = (y: number) => `${y}-${pad(mo)}-${pad(d)}`;
  let day: string;
  if (year)
    day = yearOf(year.length === 2 ? 2000 + Number(year) : Number(year));
  else {
    day = yearOf(parts(today)[0]);
    if (day < today) day = yearOf(parts(today)[0] + 1);
  }
  return realDay(day) ? { day } : { code: "date.formato" };
}

/** 17/12/2026, as the picker writes it. */
export function dayShown(day: string) {
  const [y, m, d] = parts(day);
  return `${pad(d)}/${pad(m)}/${y}`;
}

/** The day's place in the week, 0 for Monday. */
export const weekdayIndex = (day: string) => (noon(day).getUTCDay() + 6) % 7;
const weekdayOf = (day: string) => WEEKDAYS[weekdayIndex(day)];

/** «jueves 17 de diciembre de 2026»: a day's button's name. */
export function dayLabel(day: string) {
  const [y, m, d] = parts(day);
  return `${weekdayOf(day).long} ${d} de ${MONTHS[m - 1]} de ${y}`;
}

/** «17 de diciembre de 2026»: a day as the app writes it, as momentShown's; dayShown is how one is typed. */
export function dayLong(day: string) {
  const [y, m, d] = parts(day);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

/** A date's words where a line or a sentence starts: Spanish gives days and months no capital elsewhere. */
export const atStart = (words: string) =>
  `${words[0].toUpperCase()}${words.slice(1)}`;

/** «jueves 17 de diciembre». */
export function dayWords(day: string) {
  const [, m, d] = parts(day);
  return `${weekdayOf(day).long} ${d} de ${MONTHS[m - 1]}`;
}

/** «Diciembre de 2026». */
export function monthTitle(day: string) {
  const [y, m] = parts(day);
  return `${atStart(MONTHS[m - 1])} de ${y}`;
}

/** The month's weeks from Monday, its first day given; a day of another month is null. */
export function monthGrid(first: string) {
  const lead = weekdayIndex(first);
  const [y, m] = parts(first);
  const length = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`),
  ];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) =>
    cells.slice(w * 7, w * 7 + 7),
  );
}
