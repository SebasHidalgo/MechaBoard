"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

const CONTROLS = "a[href], button, input, select, textarea, [role='button']";

// One-handed CTA on phones: after the hero, never over another control, the story, the plans or the form.
export function MobileCta() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    const hero = document.querySelector(".hero");
    // The plans carry their own CTA; the story's stills need the whole screen.
    const zonesEls = [
      "#demo",
      "#precios",
      '[data-brake-story="live"]',
      '[data-brake-story="still"] > ol',
    ]
      .map((q) => document.querySelector(q))
      .filter((n): n is Element => !!n);
    if (!el || !hero) return;
    let strip: IntersectionObserver | null = null;
    let zones: IntersectionObserver | null = null;
    const inZone = new Set<Element>();
    const under = new Set<Element>();
    const update = () => {
      // Controls in hidden story cards don't count.
      const covered = [...under].some((n) => !n.closest("[inert]"));
      el.dataset.shown = String(!inZone.size && !covered);
    };
    const observe = () => {
      strip?.disconnect();
      zones?.disconnect();
      under.clear();
      inZone.clear();
      // Bottom band the bar occupies, plus a margin, so it hides before a control slides under it.
      const band = el.offsetHeight + 24;
      strip = new IntersectionObserver(
        (entries) => {
          for (const e of entries)
            if (e.isIntersecting) under.add(e.target);
            else under.delete(e.target);
          update();
        },
        { rootMargin: `-${Math.max(0, innerHeight - band)}px 0px 0px 0px` },
      );
      document.querySelectorAll(CONTROLS).forEach((n) => {
        if (!el.contains(n)) strip!.observe(n);
      });
      zones = new IntersectionObserver((entries) => {
        for (const e of entries)
          if (e.isIntersecting) inZone.add(e.target);
          else inZone.delete(e.target);
        update();
      });
      zones.observe(hero);
      zonesEls.forEach((n) => zones!.observe(n));
    };
    observe();
    // Story cards toggle inert as they scroll; re-check then.
    const mo = new MutationObserver(update);
    mo.observe(document.body, { subtree: true, attributeFilter: ["inert"] });
    addEventListener("resize", observe);
    return () => {
      strip?.disconnect();
      zones?.disconnect();
      mo.disconnect();
      removeEventListener("resize", observe);
    };
  }, []);
  return (
    <div ref={bar} className="bar" data-shown="false">
      <Button asChild variant="ink" size="lg" className="w-full">
        <a href="#demo">Quiero ser taller piloto</a>
      </Button>
    </div>
  );
}
