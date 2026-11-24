import { expect, test, type Page } from "@playwright/test";
import {
  type Gesture,
  freezeSvh,
  installRecorder,
  runGesture,
  sectionTop,
} from "./scroll-jump";

// Runs on the iphone-webkit and android-chromium projects only.

async function open(page: Page) {
  await installRecorder(page);
  await page.goto("/");
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready);
  await freezeSvh(page);
}

const SLOW = 700;
const FAST = 3200;

test.describe("the detector itself", () => {
  test("catches a forced jump and a forced shift", async ({ page }) => {
    await open(page);
    const top = await sectionTop(page, "#producto");
    await page.evaluate(() => {
      (window as unknown as { __jumpInject: () => void }).__jumpInject = () => {
        setTimeout(() => scrollBy({ top: 400, behavior: "instant" }), 500);
        setTimeout(() => {
          const d = document.createElement("div");
          d.style.height = "120px";
          document.querySelector("main")!.prepend(d);
        }, 1500);
      };
    });
    const jumps = await runGesture(page, {
      dir: "down",
      speed: SLOW,
      from: top,
      to: top + 2400,
    });
    const kinds = new Set(jumps.map((j) => j.kind));
    expect(
      kinds.has("moved on its own") || kinds.has("faster than the gesture"),
    ).toBe(true);
    expect(kinds.has("layout shift")).toBe(true);
  });
});

test("the 3D takes over mid-scroll without a jump", async ({ page }) => {
  test.setTimeout(150_000);
  // The model lands while the visitor is already scrolling through the story on stills.
  await page.route(/\.glb$/, async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await open(page);
  const top = await sectionTop(page, '[data-brake-story="live"]');
  expect(
    await runGesture(page, {
      dir: "down",
      speed: SLOW,
      from: top,
      to: top + 4000,
    }),
  ).toEqual([]);
});

test.describe("no scroll jumps", () => {
  test.setTimeout(150_000);

  test.describe("'Ya está.' and the form", () => {
    for (const [name, g] of [
      ["down slow", { dir: "down", speed: SLOW }],
      ["down fast", { dir: "down", speed: FAST }],
      ["up slow", { dir: "up", speed: SLOW }],
      ["up fast", { dir: "up", speed: FAST }],
      ["down, address bar hides", { dir: "down", speed: SLOW, bar: 60 }],
      ["up, address bar shows", { dir: "up", speed: SLOW, bar: -60 }],
    ] as [string, Gesture][]) {
      test(name, async ({ page }) => {
        await open(page);
        const top = await sectionTop(page, "#precios");
        const end = await page.evaluate(
          () => document.documentElement.scrollHeight - innerHeight,
        );
        const range =
          g.dir === "down" ? { from: top, to: end } : { from: end, to: top };
        expect(await runGesture(page, { ...g, ...range })).toEqual([]);
      });
    }
  });

  test.describe("whole page", () => {
    for (const [name, g] of [
      ["down slow", { dir: "down", speed: SLOW }],
      ["down fast", { dir: "down", speed: FAST }],
      ["up slow", { dir: "up", speed: SLOW }],
      ["up fast", { dir: "up", speed: FAST }],
      ["down, address bar hides", { dir: "down", speed: FAST, bar: 60 }],
      ["up, address bar shows", { dir: "up", speed: FAST, bar: -60 }],
    ] as [string, Gesture][]) {
      test(name, async ({ page }) => {
        await open(page);
        expect(await runGesture(page, g)).toEqual([]);
      });
    }
  });
});
