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
  await expect(page.locator(`${live} [data-story-still]`)).toHaveCount(1);
  await expect(page.locator(`${live} [data-story-still="0"]`)).toBeHidden();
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
    "Cotización",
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
        localStorage.setItem("llave.gl", "weak");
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

  test("a first visit probes after paint and stores the verdict", async ({
    page,
  }) => {
    await page.goto("/");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("llave.gl")))
      .toMatch(/^(ok|weak)$/);
  });
});
