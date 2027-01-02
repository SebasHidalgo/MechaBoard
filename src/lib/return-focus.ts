"use client";

/** The sections around an element, the closest first, then the page: asked while it is still there. */
export function sectionsOf(el: Element | null) {
  const around: Element[] = [];
  for (let s = el; (s = s?.parentElement?.closest("section, main") ?? null);)
    around.push(s);
  return around;
}

// The first heading on screen of the closest section still in the page.
function landing(around: Element[]) {
  for (const s of around) {
    if (!s.isConnected) continue;
    for (const h of s.querySelectorAll<HTMLElement>("h1, h2, h3"))
      if (h.getClientRects().length) return h;
  }
  return null;
}

/** The focus to the closest of those sections still in the page, on its heading. */
export function land(around: Element[], options?: FocusOptions) {
  const heading = landing(around);
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus(options);
}

/** Gives the focus back to what opened a dialog; once its row leaves, now or later, to its section's heading, never the page's start (docs/design-system.md, "Confirmations and feedback"). */
export function returnFocus(
  opener: HTMLElement | null,
  around: Element[],
  options?: FocusOptions,
) {
  if (!opener?.isConnected) return land(around);
  opener.focus(options);
  // The answer's page may take the row out after this: watched until the person moves on.
  const done = new AbortController();
  const { signal } = done;
  const watch = new MutationObserver(() => {
    if (document.activeElement === opener) return;
    done.abort();
    // In place: a row that leaves never moves the page under whoever reads it.
    if (!opener.isConnected && document.activeElement === document.body)
      land(around, { preventScroll: true });
  });
  signal.addEventListener("abort", () => watch.disconnect());
  watch.observe(document.body, { childList: true, subtree: true });
  const moved = (e: Event) => e.target !== opener && done.abort();
  document.addEventListener("focusin", moved, { signal });
  document.addEventListener("pointerdown", moved, { signal, capture: true });
}
