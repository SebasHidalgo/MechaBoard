import { expect, test, type Page } from "@playwright/test";
import { CHAPTERS } from "../../src/features/brake-story/timeline";

// Desktop 3D: the model is never covered and never clipped by the canvas.

const live = '[data-brake-story="live"]';
// Things that must never sit on the model; part dots and leader lines point at it on purpose.
const COVERS = [
  "[data-story-card]",
  ".tag-text",
  ".progress",
  ".note",
  ".board",
  ".skip",
  ".bar",
];

async function overlapsAt(page: Page, p: number) {
  await page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector<HTMLElement>(sel)!;
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: top + (el.offsetHeight - window.innerHeight) * p,
        behavior: "instant",
      });
    },
    [live, p] as const,
  );
  // First the story must reach the requested p, then the scene must have drawn that same progress.
  await expect
    .poll(
      () =>
        page.evaluate(
          ([sel, want]) => {
            const v = document
              .querySelector<HTMLElement>(sel)!
              .style.getPropertyValue("--story-p");
            const s = document.querySelector<HTMLElement>("[data-brake-scene]");
            return (
              Math.abs(Number(v) - want) < 0.002 && s?.dataset.settled === v
            );
          },
          [live, p] as const,
        ),
      { timeout: 20_000, message: `3D scene never settled at p=${p}` },
    )
    .toBe(true);
  // Let card and label fades land.
  await page.waitForTimeout(150);
  return page.evaluate((covers) => {
    const scene = document.querySelector<HTMLElement>("[data-brake-scene]")!;
    const c = scene.getBoundingClientRect();
    const [x0, y0, x1, y1] = scene.dataset.partsBox!.split(",").map(Number);
    const parts = {
      left: c.left + x0 * c.width,
      top: c.top + y0 * c.height,
      right: c.left + x1 * c.width,
      bottom: c.top + y1 * c.height,
    };
    const hits: string[] = [];
    // Camera framing: no part may leave the canvas.
    if (scene.dataset.clipped) hits.push(`clipped: ${scene.dataset.clipped}`);
    for (const sel of covers)
      for (const n of document.querySelectorAll<HTMLElement>(sel)) {
        const cs = getComputedStyle(n);
        if (cs.visibility === "hidden" || cs.display === "none") continue;
        // The screen-reader copy of the story is clipped to 1 px; it covers nothing.
        if (n.closest('[data-brake-story="still"]')) continue;
        // Faded-out layers do not cover anything.
        let o = 1;
        for (let e: HTMLElement | null = n; e; e = e.parentElement)
          o *= Number(getComputedStyle(e).opacity);
        if (o < 0.05) continue;
        const r = n.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const ix =
          Math.min(r.right, parts.right) - Math.max(r.left, parts.left);
        const iy =
          Math.min(r.bottom, parts.bottom) - Math.max(r.top, parts.top);
        if (ix > 1 && iy > 1)
          hits.push(
            `${sel} ${n.className.toString().split(" ")[0]} over parts by ${Math.round(ix)}×${Math.round(iy)}`,
          );
      }
    return hits;
  }, COVERS);
}

test.describe("model never covered", () => {
  test.skip(
    ({ isMobile }) => isMobile,
    "sizes are set per test on the desktop project",
  );

  // Live 3D is desktop only; phones and tablets get the touch story.
  for (const [w, h] of [
    [1024, 768],
    [1280, 800],
    [1440, 900],
  ]) {
    test(`${w}×${h}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript(() => {
        window.__brakeTest = { live: true };
      });
      await page.setViewportSize({ width: w, height: h });
      await page.goto("/");
      const found: string[] = [];
      for (const c of CHAPTERS)
        for (const p of [c.start + 0.02, (c.start + c.end) / 2, c.end - 0.01])
          for (const hit of await overlapsAt(page, Math.min(1, p)))
            found.push(`${c.id}@${p.toFixed(2)}: ${hit}`);
      expect(found).toEqual([]);
    });
  }
});
