// A pop-up in the top layer, placed from its field (F2-F3): the Select's list, the year picker's grid (F2-F4), the date and time pickers (F2-H2).

// The top layer, where no box that clips its field (a row, a panel) can cut the list (F2-F3).
export const canPop = () =>
  typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

// The gap to the field, the room kept from the window's edge, the list's tallest (max-h-80) and least before the page moves.
const GAP = 4;
const EDGE = 8;
const TALLEST = 320;
const LEAST = 160;

/** Places an open list under its field, or over it when there is more room there, as the page scrolls or the keyboard opens; returns its stop. `whole`: the room a pop-up needs shown whole (a calendar), wider than its field if need be, kept inside the window. */
export function follow(
  list: HTMLElement,
  whole: { width: number; height: number } | null = null,
) {
  const field = list.parentElement;
  if (!field) return;
  let moved = false;
  // The boxes that scroll around the field first (a sheet over a locked page), then the page (F2-F4).
  const lift = (by: number) => {
    for (let box = field.parentElement; box && Math.abs(by) >= 1;) {
      if (/auto|scroll/.test(getComputedStyle(box).overflowY)) {
        const was = box.scrollTop;
        box.scrollTop += by;
        by -= box.scrollTop - was;
      }
      box = box.parentElement;
    }
    if (Math.abs(by) >= 1) scrollBy(0, by);
  };
  const place = () => {
    const at = field.getBoundingClientRect();
    const view = window.visualViewport;
    const top = view?.offsetTop ?? 0;
    const bottom = top + (view?.height ?? innerHeight);
    const below = bottom - at.bottom - GAP - EDGE;
    const above = at.top - top - GAP - EDGE;
    // Neither side has room for a few options (a phone's keyboard open): the field comes up, once.
    if (!moved && Math.max(below, above) < (whole?.height ?? LEAST)) {
      moved = true;
      lift(at.top - top - (bottom - top) / 4);
      return place();
    }
    const tallest = whole?.height ?? TALLEST;
    const tall = Math.min(tallest, list.scrollHeight + 4);
    const up = below < tall && above > below;
    const s = list.style;
    const room = document.documentElement.clientWidth - 2 * EDGE;
    const width = whole
      ? Math.min(Math.max(at.width, whole.width), room)
      : at.width;
    s.left = `${whole ? Math.min(Math.max(at.left, EDGE), EDGE + room - width) : at.left}px`;
    s.width = `${width}px`;
    s.maxHeight = `${Math.max(Math.min(tallest, up ? above : below), 0)}px`;
    s.top = up ? "auto" : `${at.bottom + GAP}px`;
    s.bottom = up
      ? `${document.documentElement.clientHeight - at.top + GAP}px`
      : "auto";
  };
  place();
  let frame = 0;
  const later = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  };
  addEventListener("scroll", later, true);
  addEventListener("resize", later);
  window.visualViewport?.addEventListener("resize", later);
  window.visualViewport?.addEventListener("scroll", later);
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("scroll", later, true);
    removeEventListener("resize", later);
    window.visualViewport?.removeEventListener("resize", later);
    window.visualViewport?.removeEventListener("scroll", later);
  };
}
