"use client";

import { useRef } from "react";

// R11's pause after typing.
const PAUSE_MS = 200;

// A link that opens here, in this tab: another tab's, or a place on this same page, leaves the search be.
function leads(e: Event) {
  // Held already by a form with unsaved changes, which asks first (KeptForm): nothing opens yet.
  if (e.defaultPrevented) return false;
  if (e.type === "submit") return true;
  const { button, metaKey, ctrlKey, shiftKey, altKey } = e as MouseEvent;
  if (button || metaKey || ctrlKey || shiftKey || altKey) return false;
  const link =
    e.target instanceof Element &&
    e.target.closest<HTMLAnchorElement>("a[href]");
  if (!link || (link.target && link.target !== "_self")) return false;
  return !link.getAttribute("href")!.startsWith("#");
}

/** A box's search, sent once the typing stops. What the person opens or sends before then drops it: going late, it would take them back (docs/forms.md, "Searches"). */
export function useSearchPause() {
  const waiting = useRef<AbortController>(undefined);
  const drop = () => waiting.current?.abort();
  const soon = (search: () => void) => {
    drop();
    const wait = new AbortController();
    waiting.current = wait;
    const { signal } = wait;
    const timer = setTimeout(() => {
      wait.abort();
      search();
    }, PAUSE_MS);
    signal.addEventListener("abort", () => clearTimeout(timer));
    // Seen on its way down: whatever it opens has not started yet.
    const left = (e: Event) => leads(e) && wait.abort();
    document.addEventListener("click", left, { capture: true, signal });
    document.addEventListener("submit", left, { capture: true, signal });
  };
  return { soon, drop };
}
