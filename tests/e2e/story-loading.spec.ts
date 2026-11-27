import { expect, test, type Page } from "@playwright/test";

// While the model loads the story runs on stills; the GPU verdict is kept per device.

const live = '[data-brake-story="live"]';

async function toProgress(page: Page, p: number) {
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
}

// The live 3D, its loading stills and the GPU probe exist on desktop only.
test.skip(({ isMobile }) => isMobile, "live 3D is desktop only");

test("progress follows real wheel scrolling, without the test hook", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // A stored "ok" verdict is the real cached path; it only stops CI's software GPU from choosing the stills.
  await page.addInitScript(() => localStorage.setItem("mechaboard.gl", "ok"));
  // The model is held back: progress is measured on the stills, so CI's software GPU never stalls the wheel.
  await page.route(/\.glb$/, () => new Promise(() => {}));
  await page.goto("/");
  await page.waitForLoadState("load");
  const story = page.locator(live);
  await story.scrollIntoViewIfNeeded();
  const progress = () =>
    story.evaluate((el) => Number(el.style.getPropertyValue("--story-p")));
  await page.mouse.move(700, 450);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
  await expect.poll(progress, { timeout: 10_000 }).toBeGreaterThan(0.05);
  await expect(story).not.toHaveAttribute("data-chapter", "llega");
  const down = await progress();
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -400);
  await expect.poll(progress, { timeout: 10_000 }).toBeLessThan(down - 0.02);
});

test("chapter stills stand in until the 3D is ready", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    window.__brakeTest = { live: true };
  });
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\.glb$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/");
  await toProgress(page, 0.43);
  // Cotización is chapter 3: its still shows, the poster and other stills do not.
  await expect(page.locator(`${live} [data-story-still="2"]`)).toHaveAttribute(
    "data-active",
    "true",
  );
  await expect(page.locator(`${live} [data-story-still="2"]`)).toBeVisible();
  await expect(page.locator(`${live} [data-story-still="0"]`)).toHaveAttribute(
    "data-active",
    "false",
  );
  release();
  // Software WebGL (CI) needs seconds for the first frame.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const s = document.querySelector<HTMLElement>("[data-brake-scene]");
          return !!s?.dataset.settled;
        }),
      { timeout: 30_000, message: "3D scene never settled" },
    )
    .toBe(true);
  await expect(page.locator(`${live} [data-story-still="0"]`)).toBeHidden();
  await expect(page.locator(`${live} [data-story-still="2"]`)).toBeHidden();
  // A lost WebGL context brings the stills back instead of a frozen brake.
  await page.evaluate(() =>
    document
      .querySelector<HTMLCanvasElement>("[data-brake-scene] canvas")!
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context")!
      .loseContext(),
  );
  await expect(page.locator(`${live} [data-story-still="2"]`)).toBeVisible();
  await expect(page.locator("[data-brake-scene]")).toHaveCount(0);
});

test("screen readers get every chapter while the 3D story runs", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__brakeTest = { live: true };
  });
  await page.goto("/");
  const still = page.locator('[data-brake-story="still"]');
  for (const title of [
    "Recibido",
    "Diagnóstico",
    "Cotización", // the chapter keeps its name; the order state is "Esperando aprobación"
    "En reparación",
    "Entrega",
    "Vuelve",
  ])
    await expect(
      still.getByRole("heading", { name: title, exact: true }),
    ).toHaveCount(1);
  // Its links are out of the tab order; the visible story keeps the real ones.
  await expect(still.getByRole("link")).toHaveCount(0);
});

test.describe("GPU verdict per device", () => {
  test("a stored weak verdict applies before the first paint", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("mechaboard.gl", "weak");
      } catch {}
    });
    const models: string[] = [];
    page.on("request", (r) => {
      if (/\.(glb|hdr)$/.test(r.url())) models.push(r.url());
    });
    await page.goto("/", { waitUntil: "commit" });
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("html")).toHaveAttribute("data-gl", "weak");
    await page.waitForLoadState("networkidle");
    expect(models).toEqual([]);
  });

  test("a window opened narrow is probed when it widens to the live 3D", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(() => localStorage.getItem("mechaboard.gl")),
    ).toBe(null);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("mechaboard.gl")))
      .toMatch(/^(ok|weak)$/);
  });

  test("reduced motion turned off mid-visit probes before the 3D can start", async ({
    page,
  }) => {
    // The verdict as it stood when the first 3D asset was requested (three's loaders use fetch).
    await page.addInitScript(() => {
      const w = window as unknown as { __verdictAtFirst3d?: string };
      const fetch0 = window.fetch;
      window.fetch = (input, init) => {
        const url = String(input instanceof Request ? input.url : input);
        if (/\.(glb|hdr)(\?|$)/.test(url) && !("__verdictAtFirst3d" in w))
          w.__verdictAtFirst3d =
            localStorage.getItem("mechaboard.gl") ?? "none";
        return fetch0(input, init);
      };
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(() => localStorage.getItem("mechaboard.gl")),
    ).toBe(null);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("mechaboard.gl")))
      .toMatch(/^(ok|weak)$/);
    await page.waitForLoadState("networkidle");
    // If the 3D started at all, the probe had already decided.
    const atFirst = await page.evaluate(
      () =>
        (window as unknown as { __verdictAtFirst3d?: string })
          .__verdictAtFirst3d,
    );
    expect(atFirst === undefined || /^(ok|weak)$/.test(atFirst)).toBe(true);
  });

  test("a first visit probes after paint and stores the verdict", async ({
    page,
  }) => {
    await page.goto("/");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("mechaboard.gl")))
      .toMatch(/^(ok|weak)$/);
  });
});
