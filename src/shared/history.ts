// Historial's page sizes (E3): 5 by default; «Todos» is one page, cut at the cap with a notice.
export const HISTORY_SIZES = [5, 10, 15, 20, "todos"] as const;
export type HistorySize = (typeof HISTORY_SIZES)[number];
export const HISTORY_CAP = 1000;

// The address's ?mostrar=; anything not offered is the default.
export const historySize = (raw: unknown): HistorySize =>
  HISTORY_SIZES.find((s) => String(s) === raw) ?? HISTORY_SIZES[0];
