import { describe, expect, it } from "vitest";
import { pageItems } from "@/lib/pages";

// Numbered pages with an ellipsis for the pages left out: the first, the last, and the current one
// with `siblings` on each side. A gap of one page shows that page instead of an ellipsis.
describe("pageItems", () => {
  it.each([
    [1, 1, 1, [1]],
    [5, 3, 1, [1, 2, 3, 4, 5]],
    [14, 5, 1, [1, "…", 4, 5, 6, "…", 14]],
    [14, 4, 1, [1, 2, 3, 4, 5, "…", 14]],
    [14, 1, 1, [1, 2, "…", 14]],
    [14, 14, 1, [1, "…", 13, 14]],
    [14, 5, 0, [1, "…", 5, "…", 14]],
    [14, 3, 0, [1, 2, 3, "…", 14]],
    [14, 13, 0, [1, "…", 13, 14]],
  ])("%i pages, on %i, %i each side", (pages, page, siblings, expected) => {
    expect(pageItems(pages, page, siblings)).toEqual(expected);
  });

  // On a phone: at most 1 … n … last, so with the arrows the row stays at seven 44 px targets.
  it("never gives more than five items with no siblings, seven with one", () => {
    for (let pages = 1; pages <= 40; pages++)
      for (let page = 1; page <= pages; page++) {
        expect(pageItems(pages, page, 0).length).toBeLessThanOrEqual(5);
        expect(pageItems(pages, page, 1).length).toBeLessThanOrEqual(7);
      }
  });
});
