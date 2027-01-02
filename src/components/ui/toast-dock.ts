"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

// Where toasts go: docs/design-system.md, "Messages", Place.
const PHONE = "(width < 48rem)";
const GAP = 8;
const DOCKS = "[data-tab-bar], [data-action-bar], [role=dialog]";
const CONTROLS =
  "button, a[href], summary, [role=button], [role=radio], [role=checkbox], [role=combobox], input[type=checkbox], input[type=radio]";
const FIELDS = "input:not([type=hidden]), textarea, select";
// The damages' drawing: its parts are pressed on it, and their buttons are a pixel each.
const DRAWING = "[data-drawing]";
// The page's title: a computer's toast never covers it (F2-H3).
const TITLES = "main h1, [data-step-title]";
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

// How long after a finger lets go its click may come; a mouse's comes with it.
const TAP_MS = 300;

type Band = { top: number; bottom: number };
// Across, the toast's own width: a computer's toast is narrower than the page.
type Across = { left: number; right: number } | null;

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

// A title's words, not its block: a short one leaves a toast its place beside it.
function wordsBox(el: Element) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}

// The page's gutter, in pixels (--toast-inset, globals.css).
function inset() {
  const root = getComputedStyle(document.documentElement);
  return (
    parseFloat(root.getPropertyValue("--toast-inset")) *
    parseFloat(root.fontSize)
  );
}

function band(
  el: Element | null,
  lo: number,
  hi: number,
  across: Across,
  box = el?.getBoundingClientRect(),
): Band | null {
  if (!shown(el) || el === document.body || el.closest("[data-toaster]"))
    return null;
  const r = box!;
  const beside = across && (r.right <= across.left || r.left >= across.right);
  return r.bottom > lo && r.top < hi && r.width > 0 && !beside
    ? { top: r.top, bottom: r.bottom }
    : null;
}

// Every field with what names and explains it: its labels, its hint and its problem; and the drawing marked on.
function words() {
  const out: Element[] = [...document.querySelectorAll(DRAWING)];
  for (const f of document.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >(FIELDS)) {
    out.push(f, ...(f.labels ?? []));
    for (const id of (f.getAttribute("aria-describedby") ?? "").split(/\s+/)) {
      const told = id && document.getElementById(id);
      if (told) out.push(told);
    }
  }
  return out;
}

const meets = (at: number, height: number, all: Band[]) =>
  all.some((b) => b.top < at + height && b.bottom > at);

// The lowest place between `lo` and `hi` where the toast covers nothing, `gap` clear of it, or null; the highest from the top down.
function free(
  lo: number,
  hi: number,
  height: number,
  all: Band[],
  gap: number,
  down = false,
) {
  const tries = down
    ? [lo, ...all.map((b) => b.bottom + gap)]
    : [hi - height, ...all.map((b) => b.top - gap - height)];
  const fit = tries
    .filter((y) => y >= lo && y + height <= hi && !meets(y, height, all))
    .sort((a, b) => (down ? a - b : b - a));
  return fit[0] ?? null;
}

// Follows the page while toasts show; returns what stops it.
function follow(el: HTMLElement) {
  const phone = window.matchMedia(PHONE);
  let at: number | null = null;
  // A computer's toast moves to the right edge when its middle has no free place.
  let right = false;
  let frame = 0;
  let later = 0;
  let scrolled = 0;
  const release = () => {
    for (const p of ["top", "margin-left", "margin-right"])
      el.style.removeProperty(p);
    document.body.style.removeProperty("padding-bottom");
  };
  // What the toast must leave clear, within a band of the screen and the toast's width.
  const bands = (edge: number, hi: number, across: Across) => {
    const near = (c: Element) =>
      // Behind a sheet: `inert` (ConfirmDialog) or hidden by a dialog's own `aria-hidden` (Radix), it cannot be pressed.
      c.closest("[inert], [aria-hidden=true]")
        ? null
        : band(c, edge, hi, across);
    const keep = (b: Band | null): b is Band => b !== null;
    return {
      controls: [...document.querySelectorAll(CONTROLS)].map(near).filter(keep),
      fields: words().map(near).filter(keep),
      titles: [...document.querySelectorAll(TITLES)]
        .map((t) => band(t, edge, hi, across, wordsBox(t)))
        .filter(keep),
      used: [pressed, controlOf(document.activeElement)]
        .map((e) => band(e, edge, hi, across))
        .filter(keep),
    };
  };
  const onPhone = () => {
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
      const { controls, fields, used } = bands(edge, hi, null);
      const low = hi - height;
      // Clear of the fields and their words too when there is room; never of a button.
      at =
        free(lo, hi, height, [...controls, ...fields, ...used], GAP) ??
        free(lo, hi, height, [...controls, ...used], GAP) ??
        free(edge, hi, height, [...controls, ...used], 0) ??
        (meets(low, height, used) ? lo : low);
    }
    el.style.top = `${Math.max(edge, at!)}px`;
    // Room after the page's end, so its last button scrolls clear of a toast standing low.
    document.body.style.paddingBottom = `${height + GAP}px`;
  };
  // Wider, its place is the top (--toast-top), kept unless it covers a field, its words or a control; then the highest free place.
  const onComputer = () => {
    document.body.style.removeProperty("padding-bottom");
    const keep = at;
    release();
    const height = el.offsetHeight;
    const mid = el.getBoundingClientRect();
    const edge = mid.top;
    const hi = window.innerHeight - GAP;
    if (keep !== null && performance.now() - scrolled < SETTLE) at = keep;
    else {
      const side = {
        left: window.innerWidth - inset() - mid.width,
        right: window.innerWidth - inset(),
      };
      const find = (across: Across) => {
        const { controls, fields, titles, used } = bands(edge, hi, across);
        return free(
          edge,
          hi,
          height,
          [...controls, ...fields, ...titles, ...used],
          GAP,
          true,
        );
      };
      const middle = find(mid);
      const edgeOf = middle === edge ? null : find(side);
      right = edgeOf !== null && (middle === null || edgeOf < middle);
      at = (right ? edgeOf : middle) ?? edge;
    }
    if (right) {
      el.style.marginLeft = "auto";
      el.style.marginRight = `${inset()}px`;
    }
    el.style.top = `${at}px`;
  };
  const place = () => {
    frame = 0;
    if (phone.matches) {
      right = false;
      for (const p of ["margin-left", "margin-right"])
        el.style.removeProperty(p);
      onPhone();
    } else onComputer();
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

/** On a phone, toasts stand over the bottom bars, or at the lowest place where they cover no button; wider, at the top unless that covers a field or a button; still while the page scrolls. */
export function useToastDock(
  region: RefObject<HTMLElement | null>,
  newest: number | undefined,
) {
  useEffect(() => {
    // A press goes where it began: a toast that comes or moves under the finger meanwhile lets it through (F3-B).
    let letGo = 0;
    const through = (on: boolean) =>
      region.current?.toggleAttribute("data-press-through", on);
    const down = (e: PointerEvent) => {
      press(e);
      clearTimeout(letGo);
      through(!region.current?.contains(e.target as Node));
    };
    const up = (e: PointerEvent) => {
      clearTimeout(letGo);
      letGo = window.setTimeout(
        () => through(false),
        e.pointerType === "mouse" ? 0 : TAP_MS,
      );
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("keydown", enter, true);
    return () => {
      clearTimeout(letGo);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("keydown", enter, true);
    };
  }, [region]);

  useLayoutEffect(() => {
    const el = region.current;
    if (el && newest !== undefined) return follow(el);
  }, [region, newest]);
}
