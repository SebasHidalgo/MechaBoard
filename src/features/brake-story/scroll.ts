"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

let lenis: Lenis | null = null;
let users = 0;
let tick: ((time: number) => void) | null = null;

export function registerScroll() {
  gsap.registerPlugin(ScrollTrigger);
  // Address-bar resizes on phones must never trigger a refresh mid-scroll.
  ScrollTrigger.config({ ignoreMobileResize: true });
  return { gsap, ScrollTrigger };
}

// Smooth wheel only: on touch, Lenis adds nothing and its non-passive touch listeners can stall native scrolling.
const wheelOnly = () =>
  window.matchMedia("(hover: hover) and (pointer: fine)").matches;

// One Lenis per page, shared by every story section.
export function acquireLenis() {
  registerScroll();
  users++;
  if (!lenis && wheelOnly()) {
    lenis = new Lenis({
      // <html> is h-full and never grows; <body> does, so Lenis sees late content and keeps its limit.
      content: document.body,
      duration: 1.1,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      syncTouch: false,
      autoRaf: false,
    });
    lenis.on("scroll", ScrollTrigger.update);
    tick = (time) => lenis?.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
  }
  return lenis;
}

// The active Lenis, if any; in-page links must go through it or it drags the page back.
export const currentLenis = () => lenis;

export function releaseLenis() {
  users = Math.max(0, users - 1);
  if (users || !lenis) return;
  if (tick) gsap.ticker.remove(tick);
  lenis.destroy();
  lenis = null;
  tick = null;
}
