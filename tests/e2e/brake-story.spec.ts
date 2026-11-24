import { expect, test, type Page } from "@playwright/test";
import { CHAPTERS } from "../../src/features/brake-story/timeline";

const story = '[data-brake-story="live"]';

async function scrollToProgress(page: Page, p: number) {
  await page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector<HTMLElement>(sel)!;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const span = el.offsetHeight - window.innerHeight;
      window.scrollTo({ top: top + span * p, behavior: "instant" });
    },
    [story, p] as const,
  );
}

async function expectActive(page: Page, id: string) {
  const cards = page.locator(`${story} [data-story-card]`);
  await expect(
    page.locator(`${story} [data-story-card][data-chapter="${id}"]`),
  ).toHaveAttribute("data-state", "active");
  await expect(cards.and(page.locator('[data-state="active"]'))).toHaveCount(1);
  const visible = page.locator(
    `${story} [data-story-card][data-chapter="${id}"]`,
  );
  await expect(visible).toHaveAttribute("aria-hidden", "false");
  await expect
    .poll(() =>
      visible.evaluate((el) => Number(el.style.getPropertyValue("--card-in"))),
    )
    .toBeGreaterThan(0.99);
}

test.describe("brake story", () => {
  // Software WebGL in headless runs makes every frame slow.
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await page.goto("/dev/brake-story");
    await expect(page.locator(story)).toBeVisible();
  });

  test("cards follow the scroll in both directions", async ({ page }) => {
    // The cards are pure HTML; skip the 3D so software WebGL stays idle.
    await page.route(/.(glb|hdr)$/, (r) => r.abort());
    await page.reload();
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
    await expect(page.locator(story)).toHaveAttribute(
      "data-chapter",
      CHAPTERS[0].id,
    );
  });

  test("screenshots at 0, 25, 50, 75 and 100 %", async ({ page }, info) => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      await scrollToProgress(page, p);
      await page.waitForTimeout(900);
      const path = info.outputPath(`story-${Math.round(p * 100)}.png`);
      await page.screenshot({ path });
      await info.attach(`story-${Math.round(p * 100)}`, {
        path,
        contentType: "image/png",
      });
    }
  });
});
