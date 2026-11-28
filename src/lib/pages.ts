// Numbered pages for a list split in pages: the first, the last, and the current one with `siblings`
// on each side; "…" for a run of pages left out, or the page itself when only one is.
export type PageItem = number | "…";

export function pageItems(
  pages: number,
  page: number,
  siblings: number,
): PageItem[] {
  const shown = [
    ...new Set([1, pages, ...range(page - siblings, page + siblings)]),
  ]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  const items: PageItem[] = [];
  for (const n of shown) {
    const prev = items.at(-1);
    if (typeof prev === "number" && n - prev === 2) items.push(n - 1);
    else if (typeof prev === "number" && n - prev > 2) items.push("…");
    items.push(n);
  }
  return items;
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
