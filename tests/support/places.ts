import { expect, type Page } from "@playwright/test";

// What a person presses or writes in, and their form's titles, named by its own words: a form drawn again has new elements in the same places.
type Place = { what: string; at: number[] };
const placesNow = (page: Page, root: string) =>
  page.evaluate((root) => {
    const held =
      "button, a[href], summary, label, input:not([type=hidden]), textarea, select, h1, form :is(h2, h3), svg [data-zone]";
    const seen = new Map<string, number>();
    return [...document.querySelectorAll(`:is(${root}) :is(${held})`)]
      .filter((e) => e.checkVisibility() && !e.closest("[role=status]"))
      .flatMap((e) => {
        const words = (e.textContent || "").trim().slice(0, 40);
        const own = ["name", "data-zone", "aria-label", "aria-labelledby"]
          .map((a) => e.getAttribute(a))
          .find(Boolean);
        if (!words && !own) return [];
        const named = `${e.tagName.toLowerCase()} ${own ?? ""} «${words}»`;
        const n = (seen.get(named) ?? 0) + 1;
        seen.set(named, n);
        const r = e.getBoundingClientRect();
        return [
          {
            what: `${named} ${n}`,
            at: [r.left, r.top + scrollY, r.width, r.height].map(Math.round),
          },
        ];
      });
  }, root);

/** Where everything pressed or written in stands, under `root`; what it returns says what has moved or changed size since. */
export async function holdPlaces(page: Page, root = "main") {
  const before: Place[] = await placesNow(page, root);
  return async () => {
    const now = new Map(
      (await placesNow(page, root)).map((p) => [p.what, p.at]),
    );
    const both = before.filter((p) => now.has(p.what));
    // Its buttons at least: a page with none left was not measured.
    expect(
      both.some((p) => p.what.startsWith("button")),
      "a button to compare",
    ).toBe(true);
    return both.flatMap(({ what, at }) => {
      const to = now.get(what)!;
      return to.some((n, i) => Math.abs(n - at[i]) > 1)
        ? [`${what}: ${at} → ${to}`]
        : [];
    });
  };
}
