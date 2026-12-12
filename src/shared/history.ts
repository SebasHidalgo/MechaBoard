// Historial's page sizes (E3): 5 by default; «Todos» is one page, cut at the cap with a notice.
export const HISTORY_SIZES = [5, 10, 15, 20, "todos"] as const;
export type HistorySize = (typeof HISTORY_SIZES)[number];
export const HISTORY_CAP = 1000;

/** The rows a page shows: «Todos» one page cut at the cap, else `size` a page; the page held to those there are. */
export function historyWindow(
  total: number,
  page: number,
  size: number | "todos",
) {
  const all = size === "todos";
  const take = all
    ? HISTORY_CAP
    : Math.min(Math.max(1, Math.trunc(size) || 10), 100);
  const pages = all ? 1 : Math.max(1, Math.ceil(total / take));
  const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  return {
    take,
    skip: (at - 1) * take,
    page: at,
    pages,
    capped: all && total > HISTORY_CAP,
  };
}

// Which rows a page shows, counted from the newest: "Mostrando 11–20 de 134".
export const shownRange = (skip: number, count: number) => ({
  first: count ? skip + 1 : 0,
  last: count ? skip + count : 0,
});

// The address's ?mostrar=; anything not offered is the default.
export const historySize = (raw: unknown): HistorySize =>
  HISTORY_SIZES.find((s) => String(s) === raw) ?? HISTORY_SIZES[0];
