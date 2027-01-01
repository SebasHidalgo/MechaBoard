"use client";

import { useEffect } from "react";

/** The browser asks before this page's document goes (a reload, a closed tab) while `holds`: what only this tab has would go with it. */
export function useAsksToLeave(holds: boolean) {
  useEffect(() => {
    if (!holds) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [holds]);
}
