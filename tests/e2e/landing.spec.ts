import { expect, test } from "@playwright/test";

const live = '[data-brake-story="live"]';

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as {
          value: number;
          hadRecentInput: boolean;
        }[])
          if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
  });

  test("stills render from the server with no layout shift", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator('[data-brake-story="still"]')).toBeVisible();
    await expect(page.locator(live)).toBeHidden();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("load");
    const cls = await page.evaluate(
      () => (window as unknown as { __cls: number }).__cls,
    );
    expect(cls).toBeLessThan(0.01);
  });

  for (const id of ["producto", "costa-rica", "precios", "demo"]) {
    test(`#${id} lands on its section`, async ({ page }) => {
      await page.goto(`/#${id}`);
      await page.waitForLoadState("load");
      await expect
        .poll(() =>
          page
            .locator(`#${id}`)
            .evaluate((el) => Math.round(el.getBoundingClientRect().top)),
        )
        .toBeLessThanOrEqual(2);
      await expect
        .poll(() =>
          page
            .locator(`#${id}`)
            .evaluate((el) => Math.round(el.getBoundingClientRect().top)),
        )
        .toBeGreaterThanOrEqual(-2);
    });
  }

  test("footer links land on their section", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation", { name: "Pie de página" })
      .getByRole("link", { name: "Precios" })
      .click();
    await expect
      .poll(() =>
        page
          .locator("#precios")
          .evaluate((el) => Math.abs(el.getBoundingClientRect().top)),
      )
      .toBeLessThanOrEqual(2);
  });
});

test("sticky CTA never covers a control or a story still", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the bar only exists on phones");
  test.setTimeout(90_000);
  await page.goto("/");
  const covered = await page.evaluate(async () => {
    const bar = document.querySelector<HTMLElement>(".bar")!;
    const hits: string[] = [];
    const end = document.documentElement.scrollHeight - innerHeight;
    for (let y = 0; y <= end; y += 60) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 200));
      if (bar.dataset.shown !== "true") continue;
      const b = bar.getBoundingClientRect();
      for (const n of document.querySelectorAll<HTMLElement>(
        "a[href], button, input, select, textarea, [data-brake-story='still'] > ol > li > img",
      )) {
        if (bar.contains(n) || n.closest("[inert]")) continue;
        const r = n.getBoundingClientRect();
        const style = getComputedStyle(n);
        if (!r.width || style.visibility === "hidden") continue;
        if (r.bottom > b.top && r.top < b.bottom)
          hits.push(`${y}: ${n.textContent?.trim().slice(0, 30)}`);
      }
    }
    return hits;
  });
  expect(covered).toEqual([]);
});

test("the kicker wraps on a phone with no wide gap between its lines", async ({
  page,
}) => {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const kicker = page.getByText(
      "Para talleres mecánicos, pequeños y grandes",
    );
    const { size, box } = await kicker.evaluate((el) => ({
      size: parseFloat(getComputedStyle(el).fontSize),
      box: el.getBoundingClientRect().height,
    }));
    // Two lines at most, each no taller than 1.3 times the letters.
    expect(box, `${width} px`).toBeLessThanOrEqual(size * 1.3 * 2 + 1);
  }
});

// R15: a shop already in finds its way in from the top bar, on every width.
test("«Entrar» in the top bar leads to /entrar", async ({ page }) => {
  await page.goto("/");
  const enter = page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Entrar", exact: true });
  await expect(enter).toBeVisible();
  await expect(enter).toHaveAttribute("href", "/entrar");
  expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
