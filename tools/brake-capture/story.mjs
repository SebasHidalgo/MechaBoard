// Shared by capture.mjs and loop.mjs: drive the live story to a progress and wait for that exact frame.
export const LIVE = '[data-brake-story="live"]';

export async function goToProgress(page, p) {
  await page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector(sel);
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({
        top: top + (el.offsetHeight - window.innerHeight) * p,
        behavior: "instant",
      });
    },
    [LIVE, p],
  );
  // First the story must reach this progress, then the canvas must have drawn that same progress.
  await page.waitForFunction(
    ([sel, want]) => {
      const v = document.querySelector(sel).style.getPropertyValue("--story-p");
      const scene = document.querySelector("[data-brake-scene]");
      return Math.abs(Number(v) - want) < 0.002 && scene?.dataset.settled === v;
    },
    [LIVE, p],
    { timeout: 30_000 },
  );
}
