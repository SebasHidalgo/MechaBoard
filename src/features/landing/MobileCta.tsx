"use client";

import { useEffect, useRef } from "react";

// One-handed CTA on phones: after the hero, hidden while the form is on screen.
export function MobileCta() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    const hero = document.querySelector(".lc-hero");
    if (!el || !hero) return;
    // Hide while the hero, the form or any other demo button is on screen.
    const others = [
      ...document.querySelectorAll('#demo, a[href="#demo"]'),
    ].filter((n) => !el.contains(n) && !n.closest("[data-story-card]"));
    const seen = new Map<Element, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target, e.isIntersecting);
      const busy = seen.get(hero) || others.some((n) => seen.get(n));
      el.dataset.shown = String(!busy);
    });
    io.observe(hero);
    others.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);
  return (
    <div ref={bar} className="lc-bar" data-shown="false">
      <a href="#demo" className="lc-btn lc-btn-lg">
        Pedir una demo
      </a>
    </div>
  );
}
