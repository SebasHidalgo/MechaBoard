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

// The control last pressed, and the field in use: a toast never lands on them.
let pressed: Element | null = null;
// A control or a field, never the box around it: a sheet holding the focus is no field in use.
const controlOf = (el: Element | null) =>
  el?.closest(`${CONTROLS}, input, textarea, select`) ?? null;
const press = (e: Event) => {
  const at = e.target instanceof Element ? e.target : null;
  if (at?.closest("[data-toaster]")) return;
  // A tap between rows or a scroll's start presses no control.
  pressed = controlOf(at);
};
const enter = (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") press(e);
};

type Band = { top: number; bottom: number };

// A closed menu's items keep their boxes: only what a person can see counts.
const shown = (el: Element | null): el is Element =>
  !!el?.isConnected &&
  !el.closest(HIDDEN) &&
  (el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ??
    el.getClientRects().length > 0);

// How far above the layout viewport's bottom a toast stands: over the keyboard and every bar docked there.
function floor(room: number) {
  const h = window.innerHeight;
  const view = window.visualViewport;
  let gap = view ? h - (view.offsetTop + view.height) : 0;
  for (const dock of document.querySelectorAll(DOCKS)) {
    if (!shown(dock) || getComputedStyle(dock).position !== "fixed") continue;
    const r = dock.getBoundingClientRect();
    // A sheet reaching above `room` leaves the toast no place over it: the toast goes on it, clear of its buttons (F2-F4).
    if (r.bottom >= h - 1 && r.top < h && r.top >= room)
      gap = Math.max(gap, h - r.top);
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

// Follows the page while toasts show; returns what stops it.
function follow(el: HTMLElement) {
  const phone = window.matchMedia(PHONE);
  let at: number | null = null;
  let frame = 0;
  let later = 0;
  let scrolled = 0;
  const release = () => {
    el.style.removeProperty("top");
    document.body.style.removeProperty("padding-bottom");
  };
  const place = () => {
    frame = 0;
    if (!phone.matches) return release();
    const height = el.offsetHeight;
    const bar = document.querySelector(
      ".top-bar:not([style*='display: none'] *)",
    );
    const edge = bar ? bar.getBoundingClientRect().bottom : 0;
    const lo = edge + GAP;
    const hi = window.innerHeight - floor(lo + height + GAP);
    const fits = at !== null && at >= edge && at + height <= hi;
    // While the page under it moves it holds still; settled, it takes the lowest place that covers nothing.
    if (!fits || performance.now() - scrolled >= SETTLE) {
      const all: Band[] = [];
      for (const c of document.querySelectorAll(CONTROLS)) {
        // Behind a sheet: `inert` (ConfirmDialog) or hidden by a dialog's own `aria-hidden` (Radix), it cannot be pressed.
        const b = c.closest("[inert], [aria-hidden=true]")
          ? null
          : band(c, edge, hi);
        if (b) all.push(b);
      }
      const used = [pressed, controlOf(document.activeElement)]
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
  // Placed when something moves, at most once a frame: never a scan per frame while a toast waits.
  const soon = () => {
    frame ||= requestAnimationFrame(place);
  };
  const scroll = () => {
    scrolled = performance.now();
    clearTimeout(later);
    later = window.setTimeout(soon, SETTLE);
    soon();
  };
  const changed = new MutationObserver((records) => {
    if (
      records.some((r) => r.target !== document.body && !el.contains(r.target))
    )
      soon();
  });
  changed.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "class",
      "style",
      "hidden",
      "open",
      "inert",
      "data-state",
    ],
  });
  const sized = new ResizeObserver(soon);
  sized.observe(el);
  const view = window.visualViewport;
  const on: [EventTarget | null | undefined, string][] = [
    [window, "resize"],
    [view, "resize"],
    [view, "scroll"],
    [document, "focusin"],
    [document, "focusout"],
    [document, "pointerup"],
    [document, "animationend"],
    [document, "transitionend"],
    [phone, "change"],
  ];
  for (const [target, type] of on) target?.addEventListener(type, soon, true);
  window.addEventListener("scroll", scroll, true);
  place();
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(later);
    changed.disconnect();
    sized.disconnect();
    for (const [target, type] of on)
      target?.removeEventListener(type, soon, true);
    window.removeEventListener("scroll", scroll, true);
    release();
  };
}

/** On a phone, toasts stand over the bottom bars, or at the lowest place where they cover no button; still while the page scrolls. */
export function useToastDock(
  region: RefObject<HTMLElement | null>,
  newest: number | undefined,
) {
  useEffect(() => {
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", enter, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", enter, true);
    };
  }, []);

  useLayoutEffect(() => {
    const el = region.current;
    if (el && newest !== undefined) return follow(el);
  }, [region, newest]);
}
