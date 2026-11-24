import { expect, test, type Page } from "@playwright/test";
import { CHAPTERS } from "../../src/features/brake-story/timeline";

const live = '[data-brake-story="live"]';
const still = '[data-brake-story="still"]';

async function scrollToProgress(page: Page, p: number) {
  await page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector<HTMLElement>(sel)!;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const span = el.offsetHeight - window.innerHeight;
      window.scrollTo({ top: top + span * p, behavior: "instant" });
    },
    [live, p] as const,
  );
}

// Resolves once the canvas has drawn the final frame for the current progress.
async function settled(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate((sel) => {
          const p = document
            .querySelector<HTMLElement>(sel)!
            .style.getPropertyValue("--story-p");
          const scene =
            document.querySelector<HTMLElement>("[data-brake-scene]");
          return !!scene && scene.dataset.settled === p;
        }, live),
      { timeout: 20_000, message: "3D scene never settled" },
    )
    .toBe(true);
}

async function expectActive(page: Page, id: string) {
  const cards = page.locator(`${live} [data-story-card]`);
  const card = page.locator(`${live} [data-story-card][data-chapter="${id}"]`);
  await expect(card).toHaveAttribute("data-state", "active");
  await expect(cards.and(page.locator('[data-state="active"]'))).toHaveCount(1);
  await expect(card).toHaveAttribute("aria-hidden", "false");
  await expect
    .poll(() =>
      card.evaluate((el) => Number(el.style.getPropertyValue("--card-in"))),
    )
    .toBeGreaterThan(0.99);
}

test.describe("brake story, live 3D", () => {
  test.skip(({ isMobile }) => isMobile, "live 3D is desktop only");
  test.beforeEach(async ({ page }) => {
    // Force the live scene even on software WebGL (CI has no GPU).
    await page.addInitScript(() => {
      window.__brakeTest = { live: true };
    });
  });

  test("cards follow the scroll in both directions", async ({ page }) => {
    // The cards are pure HTML; skip the 3D so the run stays cheap.
    await page.route(/\.(glb|hdr)$/, (r) => r.abort());
    await page.goto("/dev/brake-story");
    await expect(page.locator(live)).toBeVisible();
    const mids = CHAPTERS.map((c) => ({ id: c.id, p: (c.start + c.end) / 2 }));
    await expectActive(page, CHAPTERS[0].id);
    for (const m of mids) {
      await scrollToProgress(page, m.p);
      await expectActive(page, m.id);
    }
    for (const m of [...mids].reverse()) {
      await scrollToProgress(page, m.p);
      await expectActive(page, m.id);
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expectActive(page, CHAPTERS[0].id);
    await expect(page.locator(live)).toHaveAttribute(
      "data-chapter",
      CHAPTERS[0].id,
    );
  });

  test("screenshots at 0, 25, 50, 75 and 100 %", async ({ page }, info) => {
    // Five settled software-rendered frames plus the model download.
    test.setTimeout(90_000);
    await page.goto("/dev/brake-story");
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      await scrollToProgress(page, p);
      await settled(page);
      const path = info.outputPath(`story-${Math.round(p * 100)}.png`);
      await page.screenshot({ path, timeout: 10_000 });
      await info.attach(`story-${Math.round(p * 100)}`, {
        path,
        contentType: "image/png",
      });
    }
  });
});

test("weak GPU gets the stills instead of the 3D", async ({ page }) => {
  await page.addInitScript(() => {
    window.__brakeTest = { weak: true };
  });
  const models: string[] = [];
  page.on("request", (r) => {
    if (/\.(glb|hdr)$/.test(r.url())) models.push(r.url());
  });
  await page.goto("/dev/brake-story");
  await expect(page.locator("html")).toHaveAttribute("data-gl", "weak");
  await expect(page.locator(still)).toBeVisible();
  await expect(page.locator(live)).toBeHidden();
  await expect(page.locator(`${still} > ol > li`)).toHaveCount(CHAPTERS.length);
  await page.waitForLoadState("networkidle");
  expect(models).toEqual([]);
});
