"use client";

import { useEffect } from "react";

// Sections land as they enter; what is on screen at load stays as painted. Its own attribute, so React never sees a change.
export function Reveal() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(
      (entries) => {
        let k = 0;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          el.style.setProperty("--reveal-delay", `${Math.min(k++, 3) * 90}ms`);
          el.dataset.revealed = "go";
          io.unobserve(el);
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    for (const el of document.querySelectorAll<HTMLElement>("[data-reveal]")) {
      const r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) continue;
      el.dataset.revealed = "wait";
      io.observe(el);
    }
    return () => io.disconnect();
  }, []);
  return null;
}
