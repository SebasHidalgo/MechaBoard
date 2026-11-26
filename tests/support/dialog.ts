import { expect, type Page } from "@playwright/test";

// Centre offsets of the open dialog's box, one sample per animation frame, from the frame it first
// paints until 700 ms later, well past the enter animation. Start it before the click that opens it.
export function sampleCentres(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ dx: number; dy: number }[]>((resolve) => {
        const out: { dx: number; dy: number }[] = [];
        let first: number | null = null;
        const tick = () => {
          const box = document
            .querySelector('[role="dialog"]')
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

// Within 2 px of the viewport's centre on every sampled frame. A busy CI WebKit paints few
// frames; the first one is the frame that matters.
export function expectCentred(centres: { dx: number; dy: number }[]) {
  expect(centres.length).toBeGreaterThan(1);
  for (const c of centres) {
    expect(Math.abs(c.dx)).toBeLessThanOrEqual(2);
    expect(Math.abs(c.dy)).toBeLessThanOrEqual(2);
  }
}
