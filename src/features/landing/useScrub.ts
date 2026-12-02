"use client";

import { useEffect, useRef } from "react";
import { track } from "@/features/brake-story/scroll";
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
    const t = track(el, {
      start,
      end,
      onUpdate: (p) => fn.current(el, p),
    });
    fn.current(el, t.progress);
    return () => t.kill();
  }, [reduced, start, end, rest]);
  return ref;
}
