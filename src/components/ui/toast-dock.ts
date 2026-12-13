"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

// Where toasts go on a phone: docs/design-system.md, "Messages", Place.
const PHONE = "(width < 48rem)";
const GAP = 8;
const DOCKS = "[data-tab-bar], [data-action-bar], [role=dialog]";
const CONTROLS =
  "button, a[href], summary, [role=button], [role=radio], [role=checkbox], [role=combobox], input[type=checkbox], input[type=radio]";
const HIDDEN = '[style*="display: none"]';
const SETTLE = 250;

// The last thing pressed, and the field in use: a toast never lands on them.
let pressed: Element | null = null;
const press = (e: Event) => {
  const at = e.target instanceof Element ? e.target : null;
  if (at && !at.closest("[data-toaster]")) pressed = at;
};
const enter = (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") press(e);
};
let scrolled = 0;
const scroll = () => (scrolled = performance.now());

type Band = { top: number; bottom: number };

// A closed menu's items keep their boxes: only what a person can see counts.
const shown = (el: Element | null): el is Element =>
  !!el?.isConnected &&
  !el.closest(HIDDEN) &&
  (el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ??
    el.getClientRects().length > 0);

// How far above the layout viewport's bottom a toast stands: over the keyboard and every bar docked there.
function floor() {
  const h = window.innerHeight;
  const view = window.visualViewport;
  let gap = view ? h - (view.offsetTop + view.height) : 0;
  for (const dock of document.querySelectorAll(DOCKS)) {
    if (!shown(dock) || getComputedStyle(dock).position !== "fixed") continue;
    const r = dock.getBoundingClientRect();
    if (r.bottom >= h - 1 && r.top < h) gap = Math.max(gap, h - r.top);
  }
  return Math.max(0, gap) + GAP;
}

function band(el: Element | null, lo: number, hi: number): Band | null {
  if (!shown(el) || el === document.body || el.closest("[data-toaster]"))
    return null;
  const r = el.getBoundingClientRect();
  return r.bottom > lo && r.top < hi && r.width > 0
    ? { top: r.top, bottom: r.bottom }
    : null;
}

const meets = (at: number, height: number, all: Band[]) =>
  all.some((b) => b.top < at + height && b.bottom > at);

// The lowest place between `lo` and `hi` where the toast covers nothing, `gap` clear of it, or null.
function free(
  lo: number,
  hi: number,
  height: number,
  all: Band[],
  gap: number,
) {
  const tries = [hi - height, ...all.map((b) => b.top - gap - height)];
  const fit = tries
    .filter((y) => y >= lo && y + height <= hi && !meets(y, height, all))
    .sort((a, b) => b - a);
  return fit[0] ?? null;
}

/** On a phone, toasts stand over the bottom bars, or at the lowest place where they cover no button; still while the page scrolls. */
export function useToastDock(
  region: RefObject<HTMLElement | null>,
  newest: number | undefined,
) {
  useEffect(() => {
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", enter, true);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", enter, true);
      window.removeEventListener("scroll", scroll, true);
    };
  }, []);

  useLayoutEffect(() => {
    const el = region.current;
    if (!el || newest === undefined) return;
    const phone = window.matchMedia(PHONE);
    let at: number | null = null;
    let frame = 0;
    const release = () => {
      el.style.removeProperty("top");
      document.body.style.removeProperty("padding-bottom");
    };
    const place = () => {
      frame = requestAnimationFrame(place);
      if (!phone.matches) return release();
      const height = el.offsetHeight;
      const bar = document.querySelector(
        ".top-bar:not([style*='display: none'] *)",
      );
      const edge = bar ? bar.getBoundingClientRect().bottom : 0;
      const lo = edge + GAP;
      const hi = window.innerHeight - floor();
      const fits = at !== null && at >= edge && at + height <= hi;
      // While the page under it moves it holds still; settled, it takes the lowest place that covers nothing.
      if (!fits || performance.now() - scrolled >= SETTLE) {
        const all: Band[] = [];
        for (const c of document.querySelectorAll(CONTROLS)) {
          const b = c.closest("[inert]") ? null : band(c, edge, hi);
          if (b) all.push(b);
        }
        const used = [pressed, document.activeElement]
          .map((e) => band(e, edge, hi))
          .filter((b) => b !== null);
        const low = hi - height;
        at =
          free(lo, hi, height, [...all, ...used], GAP) ??
          free(edge, hi, height, [...all, ...used], 0) ??
          (meets(low, height, used) ? lo : low);
      }
      el.style.top = `${Math.max(edge, at!)}px`;
      // Room after the page's end, so its last button scrolls clear of a toast standing low.
      document.body.style.paddingBottom = `${height + GAP}px`;
    };
    place();
    return () => {
      cancelAnimationFrame(frame);
      release();
    };
  }, [region, newest]);
}
