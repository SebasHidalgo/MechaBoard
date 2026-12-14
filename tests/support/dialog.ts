import { expect, type Page } from "@playwright/test";

// Centre offsets per frame for 700 ms from first paint (past the animation); call before the click.
export function sampleCentres(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ dx: number; dy: number }[]>((resolve) => {
        const out: { dx: number; dy: number }[] = [];
        let first: number | null = null;
        const tick = () => {
          // The open one: a closed year grid is a dialog too, hidden or a closed popover.
          const box = [...document.querySelectorAll('[role="dialog"]')]
            .find((d) => d.getClientRects().length > 0)
            ?.getBoundingClientRect();
          if (box) {
            first ??= performance.now();
            out.push({
              dx: box.left + box.width / 2 - window.innerWidth / 2,
              dy: box.top + box.height / 2 - window.innerHeight / 2,
            });
          }
          if (first === null || performance.now() - first < 700)
            requestAnimationFrame(tick);
          else resolve(out);
        };
        requestAnimationFrame(tick);
      }),
  );
}

// A busy CI WebKit paints few frames, so two are enough; the first is the one that matters.
export function expectCentred(centres: { dx: number; dy: number }[]) {
  expect(centres.length).toBeGreaterThan(1);
  for (const c of centres) {
    expect(Math.abs(c.dx)).toBeLessThanOrEqual(2);
    expect(Math.abs(c.dy)).toBeLessThanOrEqual(2);
  }
}
