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
  // The progress the story must show is the one of the scroll position the browser really applied
  // (pixel-rounded), not the requested p: a fixed tolerance would accept the previous frame when two
  // requested values are close. --story-p has 4 decimals, so it matches within half a step.
  await page.waitForFunction(
    ([sel]) => {
      const el = document.querySelector(sel);
      const top = el.getBoundingClientRect().top + window.scrollY;
      // The story clamps its progress to [0, 1]; so must the expectation, or endpoints never match.
      const actual = Math.min(
        1,
        Math.max(
          0,
          (window.scrollY - top) / (el.offsetHeight - window.innerHeight),
        ),
      );
      const v = el.style.getPropertyValue("--story-p");
      const scene = document.querySelector("[data-brake-scene]");
      return (
        v !== "" &&
        Math.abs(Number(v) - actual) <= 0.00006 &&
        scene?.dataset.settled === v
      );
    },
    [LIVE],
    { timeout: 30_000 },
  );
}
