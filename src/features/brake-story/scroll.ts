"use client";

import Lenis from "lenis";

// Scroll progress without a frame loop: it updates on scroll events only (docs/design-system.md, "Motion").

/** Where an element's edge meets the viewport: "top bottom", "center center", "top 85%". */
type Position = { edge: number; at: number };
type Tracked = {
  el: HTMLElement;
  start: Position;
  end: Position;
  onUpdate: (progress: number) => void;
  progress: number;
};
type Track = { readonly progress: number; kill: () => void };

const WORDS: Record<string, number> = { top: 0, center: 0.5, bottom: 1 };
const fraction = (word: string) =>
  word.endsWith("%") ? parseFloat(word) / 100 : (WORDS[word] ?? 0);
function position(text: string): Position {
  const [edge = "top", at = "top"] = text.trim().split(/\s+/);
  return { edge: fraction(edge), at: fraction(at) };
}

const tracked = new Set<Tracked>();
let viewport = 0;
let baseWidth = 0;
let baseHeight = 0;

// As GSAP measured it: a 100vh box, so a phone's address bar never moves the marks.
function measureViewport() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;top:0;height:100vh;width:0";
  document.body.appendChild(probe);
  viewport = probe.offsetHeight || innerHeight;
  probe.remove();
  baseWidth = innerWidth;
  baseHeight = innerHeight;
}

function progressOf(t: Tracked) {
  const r = t.el.getBoundingClientRect();
  const toStart = r.top + r.height * t.start.edge - viewport * t.start.at;
  const toEnd = r.top + r.height * t.end.edge - viewport * t.end.at;
  const p = toStart / (toStart - toEnd);
  return p < 0 ? 0 : p > 1 ? 1 : p || 0;
}

// Every box is read before any callback writes, so one scroll lays the page out once.
function update() {
  const list = [...tracked];
  const next = list.map(progressOf);
  list.forEach((t, i) => {
    if (!tracked.has(t) || next[i] === t.progress) return;
    t.progress = next[i];
    t.onUpdate(next[i]);
  });
}

const touchOnly = () => matchMedia("(hover: none), (pointer: coarse)").matches;
// A phone's address bar showing or hiding is not a resize.
function onResize() {
  if (
    touchOnly() &&
    innerWidth === baseWidth &&
    Math.abs(innerHeight - baseHeight) <= innerHeight * 0.25
  )
    return;
  measureViewport();
  update();
}

const LISTEN = { passive: true } as const;
function listen(on: boolean) {
  const method = on ? addEventListener : removeEventListener;
  method("scroll", update, LISTEN);
  method("resize", onResize, LISTEN);
  method("load", update, LISTEN);
}

/** Calls onUpdate with the element's 0..1 progress between start and end, whenever it changes. */
export function track(
  el: HTMLElement,
  opts: { start: string; end: string; onUpdate: (progress: number) => void },
): Track {
  if (!tracked.size) {
    measureViewport();
    listen(true);
  }
  const t: Tracked = {
    el,
    start: position(opts.start),
    end: position(opts.end),
    onUpdate: opts.onUpdate,
    progress: 0,
  };
  t.progress = progressOf(t);
  tracked.add(t);
  return {
    get progress() {
      return t.progress;
    },
    kill() {
      tracked.delete(t);
      if (!tracked.size) listen(false);
    },
  };
}

let lenis: GlidingLenis | null = null;
let users = 0;
let frame = 0;
// Lenis's own clock, which stands still between glides so a new one never jumps ahead.
let clock = 0;
let last = 0;

// Wall time, as GSAP's ticker gave it: a frame's timestamp lags when frames stall, and the glide would crawl.
function glide() {
  const now = performance.now();
  clock += Math.max(0, now - last);
  last = now;
  lenis?.raf(clock);
  frame = lenis?.isScrolling === "smooth" ? requestAnimationFrame(glide) : 0;
}

// Every glide starts in scrollTo, the wheel's and the links' alike: frames run only until it ends.
class GlidingLenis extends Lenis {
  override scrollTo(...args: Parameters<Lenis["scrollTo"]>) {
    super.scrollTo(...args);
    if (frame || this.isScrolling !== "smooth") return;
    last = performance.now();
    frame = requestAnimationFrame(glide);
  }
}

// Smooth wheel only: on touch, Lenis adds nothing and its non-passive touch listeners can stall native scrolling.
const wheelOnly = () =>
  window.matchMedia("(hover: hover) and (pointer: fine)").matches;

// One Lenis per page, shared by every story section.
export function acquireLenis() {
  users++;
  if (!lenis && wheelOnly()) {
    lenis = new GlidingLenis({
      // <html> is h-full and never grows; <body> does, so Lenis sees late content and keeps its limit.
      content: document.body,
      duration: 1.1,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      syncTouch: false,
      autoRaf: false,
    });
    // In the same frame as the glide, as the story's progress always was.
    lenis.on("scroll", update);
  }
  return lenis;
}

// The active Lenis, if any; in-page links must go through it or it drags the page back.
export const currentLenis = (): Lenis | null => lenis;

export function releaseLenis() {
  users = Math.max(0, users - 1);
  if (users || !lenis) return;
  cancelAnimationFrame(frame);
  frame = 0;
  lenis.destroy();
  lenis = null;
}
