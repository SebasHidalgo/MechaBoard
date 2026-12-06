import { expect, test, type Page } from "@playwright/test";
import { LINE } from "../../src/features/landing/copy";

const scripts = "**/_next/static/chunks/**/*.js";

// Scrolls to a share of the hero's sticky track.
const scrollHero = (page: Page, share: number) =>
  page.evaluate((share) => {
    const hero = document.querySelector<HTMLElement>(".hero")!;
    const top = hero.getBoundingClientRect().top + scrollY;
    scrollTo({
      top: top + (hero.offsetHeight - innerHeight) * share,
      behavior: "instant",
    });
  }, share);

const act = (page: Page) =>
  page.locator(".hero").evaluate((el) => (el as HTMLElement).dataset.act);

// Where the answer's bottom sits, as a share of the stage's height.
const answerDepth = (page: Page) =>
  page.evaluate(() => {
    const stage = document
      .querySelector(".hero-stage")!
      .getBoundingClientRect();
    const answer = document
      .querySelector(".bub--answer")!
      .getBoundingClientRect();
    return (answer.bottom - stage.top) / stage.height;
  });

test.describe("live", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".hero.is-live")).toBeAttached();
  });

  test("the answer falls to the floor and sweeps every bubble away", async ({
    page,
  }) => {
    expect(await act(page)).toBe("1");
    // Let the noise pile up first.
    await page.waitForTimeout(1500);
    await scrollHero(page, 0.3);
    await expect.poll(() => act(page)).toBe("2");
    await expect.poll(() => answerDepth(page)).toBeGreaterThan(0.85);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            [...document.querySelectorAll<HTMLElement>(".bub--q")].filter(
              (b) => getComputedStyle(b).visibility !== "hidden",
            ).length,
        ),
      )
      .toBe(0);
    await expect(page.locator(".hero-tag")).toBeVisible();
  });

  test("act three: the board rises and the customer's car moves to «Listo»", async ({
    page,
  }) => {
    await scrollHero(page, 0.3);
    await expect.poll(() => act(page)).toBe("2");
    await scrollHero(page, 0.7);
    await expect.poll(() => act(page)).toBe("3");
    const board = page.locator(".hero-board");
    await expect(board).toBeInViewport();
    await expect(board.getByText(/pasa a Listo/)).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator(".hb-mover")
          .evaluate((el) => getComputedStyle(el).transform),
      )
      .toBe("none");
    await expect
      .poll(() =>
        page
          .locator(".hb-yes")
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBe(1);
    // Back to the top: the noise again.
    await scrollHero(page, 0);
    await expect.poll(() => act(page)).toBe("1");
  });

  test("a visit that lands mid-track starts at its act", async ({ page }) => {
    await scrollHero(page, 0.7);
    await expect.poll(() => act(page)).toBe("3");
    const y = await page.evaluate(() => scrollY);
    // The place a reload restores, set by hand before the hero goes live: WebKit under test often restores the top.
    await page.addInitScript((y) => {
      history.scrollRestoration = "manual";
      document.addEventListener("DOMContentLoaded", () => {
        scrollTo({ top: y, behavior: "instant" });
        (window as unknown as { early: boolean }).early =
          !document.querySelector(".hero.is-live");
      });
    }, y);
    await page.reload();
    await expect(page.locator(".hero.is-live")).toBeAttached();
    expect(
      await page.evaluate(
        () => (window as unknown as { early: boolean }).early,
      ),
    ).toBe(true);
    await expect.poll(() => act(page)).toBe("3");
  });
});

// The headline once shifted and changed weight with nothing moving: its weight followed the pile.
test("the headline holds its size and weight while the pile falls", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const samples = await page.evaluate(async () => {
    const h1 = document.querySelector("h1")!;
    const seen = new Set<string>();
    for (let i = 0; i < 16; i++) {
      const r = h1.getBoundingClientRect();
      seen.add(
        `${getComputedStyle(h1).fontWeight} ${Math.round(r.width)}×${Math.round(r.height)}`,
      );
      await new Promise((done) => setTimeout(done, 250));
    }
    return [...seen];
  });
  expect(samples).toHaveLength(1);
});

test("without scripts, the headline, the line, the action and the board read", async ({
  page,
}) => {
  await page.route(scripts, (r) => r.abort());
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /¿Ya está\s*mi carro\?/,
  );
  await expect(page.getByText(LINE)).toBeVisible();
  await expect(
    page.locator(".hero-act").getByRole("link", {
      name: "Quiero ser taller piloto",
    }),
  ).toBeVisible();
  const board = page.locator(".hero-board");
  await board.scrollIntoViewIfNeeded();
  await expect(board).toBeVisible();
  await expect(board.getByText(/pasa a Listo/)).toBeVisible();
  await expect(page.locator(".hero.is-live")).toHaveCount(0);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("a still poster tells all three acts", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("load");
    await expect(page.locator(".hero.is-live")).toHaveCount(0);
    // The noise, still.
    await expect(page.locator(".bub--q").first()).toBeVisible();
    // The answer on top of it.
    await expect(page.locator(".bub--answer")).toBeVisible();
    // The board, the car already in «Listo».
    await page.locator(".hero-board").scrollIntoViewIfNeeded();
    await expect(page.locator(".hb-yes")).toBeVisible();
    expect(
      await page
        .locator(".hb-mover")
        .evaluate((el) => getComputedStyle(el).transform),
    ).toBe("none");
  });
});

test("reduced motion turned on mid-visit stops the pile and brings the still poster back", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".hero.is-live")).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".hero.is-live")).toHaveCount(0);
  await expect(page.locator(".hero")).toHaveAttribute("data-act", "3");
  await expect(page.locator(".bub--answer")).toBeVisible();
  // Some frames later, so a loop still running would have placed it again.
  await page.waitForTimeout(250);
  // Placed by the poster's own layout, not where the physics last left it.
  expect(
    await page
      .locator(".bub--q")
      .first()
      .evaluate((el) => (el as HTMLElement).style.transform),
  ).toBe("");
});

test("the bubbles and the board's columns are hidden from screen readers", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".pile")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".hb-cols")).toHaveAttribute("aria-hidden", "true");
  // Focus: the top bar first, then the hero's action.
  await page.keyboard.press("Tab");
  await expect(page.locator(".top a:visible").first()).toBeFocused();
});
