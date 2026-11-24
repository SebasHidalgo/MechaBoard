"use client";

import { useEffect } from "react";
import { currentLenis } from "@/features/brake-story/scroll";

// Where a target's top belongs: at its scroll margin.
const destination = (t: HTMLElement) =>
  t.getBoundingClientRect().top +
  scrollY -
  (parseFloat(getComputedStyle(t).scrollMarginTop) || 0);

const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

function jump(target: HTMLElement) {
  const reduced = reducedMotion();
  const lenis = currentLenis();
  // Land again once motion stops, in case layout above the target moved on the way.
  const settle = () => {
    const y = destination(target);
    if (Math.abs(y - scrollY) > 2) {
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else scrollTo({ top: y, behavior: "instant" });
    }
  };
  if (lenis) {
    // Through Lenis: a native jump mid-glide is dragged back to Lenis's old target.
    lenis.scrollTo(destination(target), {
      immediate: reduced,
      force: true,
      onComplete: settle,
    });
    if (reduced) settle();
  } else {
    // Also cancels a phone's momentum scroll, which would otherwise carry the page past the target.
    scrollTo({
      top: destination(target),
      behavior: reduced ? "instant" : "smooth",
    });
    if (reduced) settle();
    else addEventListener("scrollend", settle, { once: true, passive: true });
  }
  // Keyboard and screen-reader users continue from the target.
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

// Every same-page #link on the marketing pages: one click lands, on desktop (Lenis) and touch alike.
export function InPageLinks() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || a.target) return;
      const url = new URL(a.href);
      if (
        !url.hash ||
        url.origin !== location.origin ||
        url.pathname !== location.pathname
      )
        return;
      const target = document.getElementById(
        decodeURIComponent(url.hash.slice(1)),
      );
      if (!target) return;
      e.preventDefault();
      if (location.hash !== url.hash) history.pushState(null, "", url.hash);
      jump(target);
    };
    // Capture: runs before next/link, which then sees the click handled.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
