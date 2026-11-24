import { expect, test, type Page } from "@playwright/test";
import { CHAPTERS } from "../../src/features/brake-story/timeline";

const live = '[data-brake-story="live"]';

async function goToProgress(page: Page, p: number) {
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
  // Settled = the canvas drew the final frame for this progress.
  await expect
    .poll(
      () =>
        page.evaluate((sel) => {
          const p = document
            .querySelector<HTMLElement>(sel)!
            .style.getPropertyValue("--story-p");
          const s = document.querySelector<HTMLElement>("[data-brake-scene]");
          return s?.dataset.settled === p ? (s.dataset.clipped ?? "") : null;
        }, live),
      { timeout: 20_000, message: "3D scene never settled" },
    )
    .not.toBeNull();
  return page.evaluate(
    () =>
      document.querySelector<HTMLElement>("[data-brake-scene]")!.dataset
        .clipped,
  );
}

test.describe("camera framing", () => {
  test.skip(
    ({ isMobile }) => isMobile,
    "widths are set per test on the desktop project",
  );

  for (const width of [1440, 1280, 1024, 390, 360]) {
    test(`no part clipped at ${width} px`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.addInitScript(() => {
        window.__brakeTest = { live: true };
      });
      await page.setViewportSize({ width, height: width > 500 ? 900 : 800 });
      await page.goto("/");
      const clipped: string[] = [];
      for (const c of CHAPTERS) {
        for (const p of [(c.start + c.end) / 2, c.end - 0.01]) {
          const parts = await goToProgress(page, Math.min(1, p));
          if (parts) clipped.push(`${c.id}@${p.toFixed(2)}: ${parts}`);
        }
      }
      expect(clipped).toEqual([]);
    });
  }
});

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

test("sticky CTA never covers a control", async ({ page, isMobile }) => {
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
        "a[href], button, input, select, textarea",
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

test.describe("pilot form", () => {
  test("accepts real names and says it is not connected", async ({ page }) => {
    await page.goto("/#demo");
    const form = page.locator("#demo form");
    await form.getByLabel("Su nombre").fill("  Sebastián Mora ");
    await form.getByLabel("Nombre del taller").fill("Taller Mora");
    await form.getByLabel(/WhatsApp/).fill("8123-4567");
    await form.getByLabel("Mecánicos en el taller").selectOption("1-2");
    await form
      .getByRole("button", { name: "Quiero ser taller piloto" })
      .click();
    const done = page.locator("#demo [role=status]");
    await expect(done).toContainText("aún no está conectado");
    await expect(done).toContainText("Gracias, Sebastián.");
    await done.getByRole("button", { name: "Volver al formulario" }).click();
    await expect(form.getByLabel("Nombre del taller")).toHaveValue(
      "Taller Mora",
    );
  });

  test("rejects a name made of spaces", async ({ page }) => {
    await page.goto("/#demo");
    const form = page.locator("#demo form");
    await form.getByLabel("Su nombre").fill("   ");
    await form.getByLabel("Nombre del taller").fill("Taller Mora");
    await form.getByLabel(/WhatsApp/).fill("81234567");
    await form.getByLabel("Mecánicos en el taller").selectOption("3-5");
    await form
      .getByRole("button", { name: "Quiero ser taller piloto" })
      .click();
    await expect(page.locator("#demo [role=status]")).toHaveCount(0);
    const name = form.getByRole("textbox", { name: /Su nombre/ });
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toBeFocused();
    await expect(form.locator("#err-nombre")).toHaveText("Escriba su nombre.");
    // Fixing the field clears its error.
    await name.fill("Ana");
    await expect(form.locator("#err-nombre")).toHaveCount(0);
  });

  test("rejects a landline for WhatsApp", async ({ page }) => {
    await page.goto("/#demo");
    const form = page.locator("#demo form");
    await form.getByLabel("Su nombre").fill("Ana");
    await form.getByLabel("Nombre del taller").fill("Taller Mora");
    await form.getByLabel(/WhatsApp/).fill("2222-2222");
    await form.getByLabel("Mecánicos en el taller").selectOption("1-2");
    await form
      .getByRole("button", { name: "Quiero ser taller piloto" })
      .click();
    await expect(form.locator("#err-whatsapp")).toContainText(
      "Ese número es fijo",
    );
  });
});
