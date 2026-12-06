import { expect, test, type Page } from "@playwright/test";

// A still landing runs no frame loop: no battery spent while nothing moves (docs/design-system.md, "Motion").

type Place = "top" | "answer" | "board" | "after";
const PLACES: Place[] = ["top", "answer", "board", "after"];

function countFrames() {
  const real = window.requestAnimationFrame.bind(window);
  const seen = { frames: 0 };
  (window as unknown as { __frames: typeof seen }).__frames = seen;
  window.requestAnimationFrame = (cb) =>
    real((t) => {
      seen.frames++;
      cb(t);
    });
}

const frames = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __frames: { frames: number } }).__frames.frames,
  );

// Frames asked for in one second.
async function framesInASecond(page: Page) {
  const before = await frames(page);
  await page.waitForTimeout(1000);
  return (await frames(page)) - before;
}

// Through the hero's track: the noise, the answer's act, the board's act; then below the hero.
async function goTo(page: Page, place: Place) {
  await page.evaluate((place) => {
    const hero = document.querySelector<HTMLElement>(".hero")!;
    const top = hero.getBoundingClientRect().top + scrollY;
    const span = hero.offsetHeight - innerHeight;
    const to = {
      top: 0,
      answer: top + span * 0.3,
      board: top + span * 0.7,
      after:
        document.getElementById("precios")!.getBoundingClientRect().top +
        scrollY,
    }[place];
    scrollTo({ top: to, behavior: "instant" });
  }, place);
}

async function open(page: Page) {
  await page.addInitScript(countFrames);
  await page.goto("/");
  await page.waitForLoadState("load");
}

test("the hero's frames stop once the pile, the answer and the board are still", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  // The noise falls first: the loop does run while something moves.
  await expect(page.locator(".hero.is-live")).toBeAttached();
  expect(await framesInASecond(page)).toBeGreaterThan(5);
  for (const place of PLACES) {
    await goTo(page, place);
    await expect
      .poll(() => framesInASecond(page), { timeout: 30_000, message: place })
      .toBeLessThanOrEqual(1);
  }
});

test("with reduced motion, nothing runs", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  for (const place of PLACES) {
    await goTo(page, place);
    await page.waitForTimeout(500);
    expect(await framesInASecond(page), place).toBeLessThanOrEqual(1);
  }
});
