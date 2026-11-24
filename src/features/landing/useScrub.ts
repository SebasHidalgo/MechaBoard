"use client";

import { useEffect, useRef } from "react";
import { registerScroll } from "@/features/brake-story/scroll";
import { useReducedMotion } from "@/features/brake-story";

// Scrubbed 0..1 progress of an element, written as CSS vars; no play-once.
export function useScrub<T extends HTMLElement>(
  write: (el: T, p: number) => void,
  opts: { start?: string; end?: string; rest?: number } = {},
) {
  const ref = useRef<T>(null);
  const reduced = useReducedMotion();
  const fn = useRef(write);
  useEffect(() => {
    fn.current = write;
  });
  const { start = "top bottom", end = "bottom top", rest = 1 } = opts;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced) {
      fn.current(el, rest);
      return;
    }
    const { ScrollTrigger } = registerScroll();
    const st = ScrollTrigger.create({
      trigger: el,
      start,
      end,
      onUpdate: (s) => fn.current(el, s.progress),
    });
    fn.current(el, st.progress);
    return () => st.kill();
  }, [reduced, start, end, rest]);
  return ref;
}
