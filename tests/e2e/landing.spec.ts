import { expect, test, type Locator, type Page } from "@playwright/test";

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

// The server runs with PILOT_FAKE=1: database and Resend are replaced at the server boundary.
// Each test gets its own client IP, so the rate limit counts it alone.
const randomIp = () =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
async function openForm(page: Page, ip = randomIp()) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  // A fresh load each time: going to the same #demo URL would only move the hash.
  await page.goto("about:blank");
  await page.goto("/#demo");
  const form = page.locator("#demo form");
  // After hydration stamps the start time, move it back: a person takes longer than the minimum.
  const started = form.locator('input[name="inicio"]');
  await expect(started).not.toHaveValue("");
  await started.evaluate(
    (el: HTMLInputElement) => (el.value = String(Date.now() - 10_000)),
  );
  return form;
}

async function fillValid(form: Locator) {
  await form.getByLabel("Su nombre").fill("  Ñandú Muñoz ");
  await form.getByLabel("Nombre del taller").fill("Taller Ñ Sample");
  await form.getByLabel(/WhatsApp/).fill("8123-4567");
  await form.getByLabel("Mecánicos en el taller").selectOption("1-2");
  await form.getByRole("checkbox", { name: /Acepto/ }).check();
}

const send = (form: Locator) =>
  form.getByRole("button", { name: "Quiero ser taller piloto" }).click();

test.describe("pilot form", () => {
  test("sends a request and confirms it", async ({ page }) => {
    const form = await openForm(page);
    await fillValid(form);
    await send(form);
    const done = page.locator("#demo [role=status]");
    await expect(done).toHaveText(
      "Recibimos su solicitud. Le escribimos por WhatsApp en un máximo de 2 días hábiles.",
    );
    await expect(done).toBeFocused();
  });

  test("cannot be sent without consent; the notice is linked", async ({
    page,
  }) => {
    const form = await openForm(page);
    await fillValid(form);
    const consent = form.getByRole("checkbox", { name: /Acepto/ });
    await consent.uncheck();
    await send(form);
    await expect(form.locator("#err-consentimiento")).toContainText(
      "consentimiento",
    );
    await expect(consent).toBeFocused();
    await expect(page.locator("#demo [role=status]")).toHaveCount(0);
    await expect(
      form.getByRole("link", { name: "aviso de privacidad" }),
    ).toHaveAttribute("href", "/privacidad");
  });

  test("a sixth request in an hour from one IP is refused", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const ip = randomIp();
    for (let i = 0; i < 6; i++) {
      const form = await openForm(page, ip);
      await fillValid(form);
      await send(form);
      if (i < 5)
        await expect(page.locator("#demo [role=status]")).toBeVisible();
    }
    const form = page.locator("#demo form");
    await expect(form.getByRole("alert")).toContainText(
      "Intente de nuevo dentro de una hora",
    );
    // What was typed stays.
    await expect(form.getByLabel("Nombre del taller")).toHaveValue(
      "Taller Ñ Sample",
    );
  });

  test("rejects a name made of spaces", async ({ page }) => {
    await page.goto("/#demo");
    const form = page.locator("#demo form");
    await form.getByLabel("Su nombre").fill("   ");
    await form.getByLabel("Nombre del taller").fill("Taller Ñ Sample");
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
    await name.fill("Ñandú");
    await expect(form.locator("#err-nombre")).toHaveCount(0);
  });

  test("rejects a landline for WhatsApp", async ({ page }) => {
    await page.goto("/#demo");
    const form = page.locator("#demo form");
    await form.getByLabel("Su nombre").fill("Ñandú");
    await form.getByLabel("Nombre del taller").fill("Taller Ñ Sample");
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
