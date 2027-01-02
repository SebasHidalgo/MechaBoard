import { crDay, hourKept } from "./acceptance";
import { addDays, dayLong, dayWords, weekdayIndex, WEEKDAYS } from "./calendar";
import { LIMITS } from "./customers";
import { crTime, timeShown } from "./time-of-day";
import { ORDER_STATES, type OrderState } from "./tokens";

// The board (docs/f3.md, R9 and R11): its columns, its order, its filters and its words, in Costa Rica's time.

export const BOARD_HREF = "/app";
export const DELIVERED_HREF = "/app/ordenes/entregadas";

type BoardState = Exclude<OrderState, "entregado">;
/** The five columns: a delivered order leaves. */
export const BOARD_STATES = ORDER_STATES.filter(
  (s): s is BoardState => s !== "entregado",
);

type Due = { state: OrderState; promisedAt: Date | null };

/** From the moment its estimated date comes until it is ready. */
export const isLate = ({ state, promisedAt }: Due, now: Date) =>
  promisedAt !== null &&
  promisedAt <= now &&
  state !== "listo" &&
  state !== "entregado";

const MINUTE = 60_000;
/** «40 min», «3 h», «2 días»: how long since; never under a minute. */
export function waited(from: Date, now: Date) {
  const minutes = Math.floor((now.getTime() - from.getTime()) / MINUTE);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 día" : `${days} días`;
}

/** «hoy, 4:00 p. m.», «ayer, …», «el jueves 14, …» within a week, «el 21 de enero, …» further. */
export function whenShown(at: Date, now: Date) {
  const day = crDay(at);
  const today = crDay(now);
  const number = Number(day.slice(8));
  const words =
    day === today
      ? "hoy"
      : day === addDays(today, 1)
        ? "mañana"
        : day === addDays(today, -1)
          ? "ayer"
          : day > addDays(today, -7) && day < addDays(today, 7)
            ? `el ${WEEKDAYS[weekdayIndex(day)].long} ${number}`
            : day.slice(0, 4) === today.slice(0, 4)
              ? `el ${dayWords(day).replace(/^\S+ /, "")}`
              : `el ${dayLong(day)}`;
  return `${words}, ${hourKept(timeShown(crTime(at)))}`;
}

/** A card's date: when it is for, when it was for, or since when a ready one waits. */
export function dueShown(o: Due & { since: Date }, now: Date) {
  if (o.state === "listo") return `Listo desde ${whenShown(o.since, now)}`;
  if (!o.promisedAt) return "Sin fecha todavía";
  return `${isLate(o, now) ? "Era para" : "Para"} ${whenShown(o.promisedAt, now)}`;
}

type Placed = { promisedAt: Date | null; receivedAt: Date; number: number };
/** Inside a state: the one due first, then the ones without a date, by arrival. */
export const onBoard = (a: Placed, b: Placed) => {
  const [x, y] = [a.promisedAt?.getTime(), b.promisedAt?.getTime()];
  if (x !== y) return (x ?? Infinity) - (y ?? Infinity);
  return a.receivedAt.getTime() - b.receivedAt.getTime() || a.number - b.number;
};

// Without accents nor capitals; what joins a word's letters goes, what parts two words stays.
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\p{M}'’.]/gu, "")
    .toLowerCase();
const wordsOf = (s: string) => plain(s).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether a vehicle is the one searched: part of its plate, or its customer's words by how each starts. */
export function searchFor(query: string) {
  const asked = wordsOf(query);
  const plate = asked.join("");
  return ({ plates, names }: { plates: string[]; names: string[] }) =>
    asked.length > 0 &&
    (plates.some((p) => wordsOf(p).join("").includes(plate)) ||
      names.some((n) => {
        const own = wordsOf(n);
        return asked.every((w) => own.some((o) => o.startsWith(w)));
      }));
}

/** The one filter at a time in `ver`; by mechanic, `mecanico` says whose. «Detenidas» comes with F3-E. */
const BOARD_FILTERS = ["atrasadas", "sin-asignar", "mecanico"] as const;
type BoardFilter = (typeof BOARD_FILTERS)[number];
export type BoardAsk = {
  query: string;
  only: BoardFilter | null;
  // Whose orders, with «mecanico» alone.
  mechanic?: string;
};
/** «Todas» said in the address, where the board itself opens on «Mías» (R12). */
const ALL = "todas";
const PERSON =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Partial<Record<string, string | string[]>>;
const one = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : "";

/** What the address asks for; `mine`, a mechanic's own id: with neither a search nor a filter, their board is «Mías». */
export function filterOf(params: Params, mine: string | null = null): BoardAsk {
  const query = one(params.q).trim().slice(0, LIMITS.name);
  const said = one(params.ver);
  if (mine && !query && !said)
    return { query, only: "mecanico", mechanic: mine };
  const only = BOARD_FILTERS.find((f) => f === said) ?? null;
  if (only !== "mecanico") return { query, only };
  const mechanic = one(params.mecanico).toLowerCase();
  // «Todos los mecánicos», or no one's id: nobody in particular.
  return PERSON.test(mechanic)
    ? { query, only, mechanic }
    : { query, only: null };
}

/** The filter as the address says it, which a search keeps. */
export const filterParams = (
  { only, mechanic }: Omit<BoardAsk, "query">,
  mine: string | null = null,
): Record<string, string> => ({
  ...(only ? { ver: only } : mine && { ver: ALL }),
  ...(only === "mecanico" && mechanic && { mecanico: mechanic }),
});

export function boardHref(ask: BoardAsk, mine: string | null = null) {
  const to = new URLSearchParams({
    ...(ask.query && { q: ask.query }),
    ...filterParams(ask, mine),
  }).toString();
  return to ? `${BOARD_HREF}?${to}` : BOARD_HREF;
}

/** When the board next reads otherwise with nothing moved: a date that comes, or «hoy» that ends. */
export function nextTurn(orders: Due[], now: Date) {
  const dates = orders.flatMap((o) =>
    o.promisedAt && o.promisedAt > now && o.state !== "listo"
      ? [o.promisedAt.getTime()]
      : [],
  );
  const midnight = new Date(`${addDays(crDay(now), 1)}T00:00:00-06:00`);
  return new Date(Math.min(midnight.getTime(), ...dates));
}
