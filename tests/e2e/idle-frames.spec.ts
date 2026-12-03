import { expect, test, type Page } from "@playwright/test";

// A still landing runs no frame loop: no battery spent while nothing moves (docs/design-system.md, "Motion").

type Place = "top" | "story" | "after";
const PLACES: Place[] = ["top", "story", "after"];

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

// Frames asked for in one second where nothing moves.
async function stillFrames(page: Page) {
  const before = await frames(page);
  await page.waitForTimeout(1000);
  return (await frames(page)) - before;
}

async function idleAt(page: Page, place: Place) {
  await page.evaluate((place) => {
    const story = [
      ...document.querySelectorAll<HTMLElement>("[data-brake-story]"),
    ].find((s) => s.offsetHeight > 0)!;
    const y = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY;
    const to = {
      top: 0,
      story: y(story) + story.offsetHeight / 3,
      after: y(document.getElementById("precios")!),
    }[place];
    scrollTo({ top: to, behavior: "instant" });
  }, place);
  await page.waitForTimeout(1500);
  return stillFrames(page);
}

async function open(page: Page) {
  await page.addInitScript(countFrames);
  await page.goto("/");
  await page.waitForLoadState("load");
}

test("a phone's landing asks for no frame while still, the story included", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the touch story");
  await open(page);
  for (const place of PLACES)
    expect(await idleAt(page, place), place).toBeLessThanOrEqual(1);
});

test("with reduced motion, nothing runs either", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  for (const place of PLACES)
    expect(await idleAt(page, place), place).toBeLessThanOrEqual(1);
});

test("the live 3D story and Lenis ask for frames only while something moves", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "live 3D is desktop only");
  test.setTimeout(60_000);
  // The live scene even on software WebGL; in this mode it draws on demand, without its idle drift.
  await page.addInitScript(() => {
    window.__brakeTest = { live: true };
  });
  await open(page);
  // The 3D takes over first (seconds in software WebGL), then draws its last frame for this place.
  await idleAt(page, "story");
  await expect(
    page.locator('[data-brake-story="live"] [data-story-still]').first(),
  ).toBeHidden({ timeout: 30_000 });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const live = document.querySelector<HTMLElement>(
            '[data-brake-story="live"]',
          )!;
          const scene =
            document.querySelector<HTMLElement>("[data-brake-scene]");
          return (
            scene?.dataset.settled === live.style.getPropertyValue("--story-p")
          );
        }),
      { timeout: 30_000, message: "3D scene never settled" },
    )
    .toBe(true);
  for (const place of PLACES)
    expect(await idleAt(page, place), place).toBeLessThanOrEqual(1);

  // A wheel glide runs frames, and they stop once it lands; below the story, so no 3D frame slows it.
  await idleAt(page, "after");
  const start = await page.evaluate(() => scrollY);
  const before = await frames(page);
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 900);
  await expect
    .poll(() => page.evaluate(() => scrollY), {
      message: "Lenis glides",
      timeout: 15_000,
    })
    .toBeGreaterThan(start + 400);
  expect((await frames(page)) - before).toBeGreaterThan(5);
  await page.waitForTimeout(1500);
  expect(await stillFrames(page)).toBeLessThanOrEqual(1);
});
