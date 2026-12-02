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

type Gpu = { draws: number; captures: number; atReady: number };
const gpu = (page: Page) =>
  page.evaluate(() => ({ ...(window as unknown as { __gpu: Gpu }).__gpu }));

// Counts the scene's WebGL draws and cube passes (binds of a cube's first face), and the passes when the 3D took over.
function countGpu() {
  const gpu = { draws: 0, captures: 0, atReady: -1 };
  (window as unknown as { __gpu: Gpu }).__gpu = gpu;
  addEventListener("DOMContentLoaded", () =>
    new MutationObserver((changes, mo) => {
      const still = changes.find(
        (c) =>
          c.target instanceof Element &&
          c.target.matches("[data-story-still].invisible"),
      );
      if (!still) return;
      gpu.atReady = gpu.captures;
      mo.disconnect();
    }).observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
      subtree: true,
    }),
  );
  const firstFace = new WeakSet<object>();
  let bound: unknown = null;
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const proto = C.prototype as unknown as Record<
      string,
      (...a: unknown[]) => unknown
    >;
    const spy = (name: string, see: (a: unknown[]) => void) => {
      const real = proto[name];
      Object.defineProperty(C.prototype, name, {
        value(this: unknown, ...a: unknown[]) {
          see(a);
          return real.apply(this, a);
        },
      });
    };
    spy("drawElements", () => gpu.draws++);
    spy("drawArrays", () => gpu.draws++);
    spy("bindFramebuffer", (a) => {
      bound = a[1];
      if (bound && firstFace.has(bound)) gpu.captures++;
    });
    spy("framebufferTexture2D", (a) => {
      if (a[2] === WebGLRenderingContext.TEXTURE_CUBE_MAP_POSITIVE_X && bound)
        firstFace.add(bound);
    });
  }
}

// Resolves once the page took the scroll to `want`, the 3D replaced the stills, and the canvas is done drawing.
async function settled(page: Page, want: number) {
  // The first load in software WebGL takes seconds: the same budget as the canvas's own settling.
  await expect(page.locator(`${live} [data-story-still]`).first()).toBeHidden({
    timeout: 20_000,
  });
  await expect
    .poll(
      () =>
        page.evaluate(
          ([sel, want]) => {
            // Right after scrollTo it still holds the last position: the scroll event that updates it comes a frame later.
            const p = document
              .querySelector<HTMLElement>(sel)!
              .style.getPropertyValue("--story-p");
            const scene =
              document.querySelector<HTMLElement>("[data-brake-scene]");
            return (
              p !== "" &&
              Math.abs(Number(p) - want) < 0.001 &&
              !!scene &&
              scene.dataset.settled === p
            );
          },
          [live, want] as const,
        ),
      { timeout: 20_000, message: "3D scene never settled" },
    )
    .toBe(true);
  // Two frames with nothing drawn: no frame is still on its way.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const count = () => (window as unknown as { __gpu: Gpu }).__gpu.draws;
          const frame = () => new Promise(requestAnimationFrame);
          const before = count();
          await frame();
          await frame();
          return count() === before;
        }),
      { timeout: 20_000, message: "3D scene kept drawing" },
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
    await page.addInitScript(countGpu);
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

  // Re-rendering the story (here, the 3D taking over from the stills) never rebuilds its lighting: seconds without a GPU.
  test("the scene's lighting is built once, before the 3D takes over", async ({
    page,
  }) => {
    await page.goto("/dev/brake-story");
    await settled(page, 0);
    await scrollToProgress(page, 0.5);
    await settled(page, 0.5);
    const { captures, atReady } = await gpu(page);
    expect(atReady).toBeGreaterThan(0);
    expect(captures).toBe(atReady);
  });

  test("screenshots at 0, 25, 50, 75 and 100 %", async ({ page }, info) => {
    // Five settled software-rendered frames plus the model download.
    test.setTimeout(90_000);
    await page.goto("/dev/brake-story");
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      await scrollToProgress(page, p);
      await settled(page, p);
      const path = info.outputPath(`story-${Math.round(p * 100)}.png`);
      // A settled frame's screenshot has no drawing in it.
      const before = await gpu(page);
      await page.screenshot({ path, timeout: 10_000 });
      expect((await gpu(page)).draws, `drawn during the ${p} shot`).toBe(
        before.draws,
      );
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
