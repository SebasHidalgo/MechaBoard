"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// Every page's title is the product's name, so Next's own announcer stays silent: this one reads out the new page's h1.
export function RouteAnnouncer() {
  const path = usePathname();
  const last = useRef<string | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => {
    const first = last.current === null;
    if (last.current === path) return;
    last.current = path;
    // A page that just loaded is read whole by the screen reader; only a move inside the app needs saying.
    if (first) return;
    const frame = requestAnimationFrame(() =>
      setSaid(document.querySelector("h1")?.textContent?.trim() ?? ""),
    );
    return () => cancelAnimationFrame(frame);
  }, [path]);
  return (
    <p
      data-route-announcer
      aria-live="assertive"
      aria-atomic="true"
      className="sr-only"
    >
      {said}
    </p>
  );
}
