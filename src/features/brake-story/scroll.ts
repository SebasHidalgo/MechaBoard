"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

let lenis: Lenis | null = null;
let users = 0;
let tick: ((time: number) => void) | null = null;

export function registerScroll() {
  gsap.registerPlugin(ScrollTrigger);
  return { gsap, ScrollTrigger };
}

// One Lenis per page, shared by every story section; touch stays native.
export function acquireLenis() {
  registerScroll();
  users++;
  if (!lenis) {
    lenis = new Lenis({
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

export function releaseLenis() {
  users = Math.max(0, users - 1);
  if (users || !lenis) return;
  if (tick) gsap.ticker.remove(tick);
  lenis.destroy();
  lenis = null;
  tick = null;
}
