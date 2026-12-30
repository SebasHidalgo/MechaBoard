import { expect, test } from "@playwright/test";

// What Next sizes a fallback by: a face's average width over these letters, in ems. Roboto is Android's, which has no Arial (F2-K).
const LETTERS = "aaabcdeeeefghiijklmnnoopqrrssttuvwxyz      ";
const FALLBACKS = [
  ["Arial", 934.5116 / 2048],
  ["Roboto", 0.4577],
] as const;

for (const [name, average] of FALLBACKS)
  test(`a title keeps its width as its face arrives, on a device with ${name}: the fallback is sized for the weight titles use (F2-J5)`, async ({
    page,
  }) => {
    await page.goto("/");
    const { real, sized, from } = await page.evaluate(
      async ([letters, average]) => {
        const title = getComputedStyle(document.querySelector("h1")!);
        // Quoted or not, as each build writes it.
        const bare = (text: string) => text.replace(/["']/g, "");
        const [face, fallback] = title.fontFamily.split(", ");
        await document.fonts.load(`${title.fontWeight} 40px ${face}`, letters);
        const span = document.createElement("span");
        span.style.cssText = `font:${title.fontWeight} 40px ${face};white-space:pre;position:absolute`;
        span.textContent = letters;
        document.body.append(span);
        const rule = [...document.styleSheets]
          .flatMap((s) => [...s.cssRules])
          .filter((r) => r instanceof CSSFontFaceRule)
          .find(
            (r) =>
              bare(r.style.getPropertyValue("font-family")) === bare(fallback),
          );
        return {
          real:
            span.getBoundingClientRect().width / letters.length / 40 / average,
          sized: parseFloat(rule!.style.getPropertyValue("size-adjust")) / 100,
          from: bare(rule!.style.getPropertyValue("src")),
        };
      },
      [LETTERS, average] as const,
    );
    expect(from).toContain(`local(${name})`);
    expect(Math.abs(sized / real - 1)).toBeLessThan(0.03);
  });

// Droid Sans Mono, the monospace face of every Android: each letter 1229 of 2048 wide.
test("a plate keeps its width as its face arrives, on Android too, which has no Arial: its monospace is sized to ours (F2-K2)", async ({
  page,
}) => {
  await page.goto("/");
  const { real, families, rule } = await page.evaluate(async () => {
    const bare = (text: string) => text.replace(/["']/g, "");
    const families = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-mono")
      .split(",")
      .map((f) => bare(f.trim()));
    // Large: Linux draws each letter a whole number of pixels wide.
    await document.fonts.load(`700 1000px "${families[0]}"`);
    const span = document.createElement("span");
    span.style.cssText = `font:700 1000px "${families[0]}";white-space:pre;position:absolute`;
    span.textContent = "ABC-1234";
    document.body.append(span);
    const face = [...document.styleSheets]
      .flatMap((s) => [...s.cssRules])
      .filter((r) => r instanceof CSSFontFaceRule)
      .find(
        (r) =>
          bare(r.style.getPropertyValue("font-family")) === "Mono Fallback",
      );
    return {
      real: span.getBoundingClientRect().width / 8 / 1000,
      families,
      rule: face && {
        from: bare(face.style.getPropertyValue("src")),
        sized: parseFloat(face.style.getPropertyValue("size-adjust")) / 100,
      },
    };
  });
  // After the resized Arial, before the system's own at its own size.
  expect(families.indexOf("Mono Fallback")).toBe(2);
  expect(rule?.from).toContain("local(Droid Sans Mono)");
  expect(Math.abs((rule!.sized * 1229) / 2048 / real - 1)).toBeLessThan(0.005);
});

// The middle of a zero drawn large: empty in numbers, crossed in plates (DANOS3).
test("a number's zero is plain, whatever its weight and its figures; a plate's is crossed, so it never reads as an O", async ({
  page,
}) => {
  await page.goto("/");
  const inked = await page.evaluate(async () => {
    const root = getComputedStyle(document.documentElement);
    const face = (token: string) =>
      root.getPropertyValue(token).split(",")[0].trim();
    const crossed = async (font: string, weight: number) => {
      await document.fonts.load(`${weight} 200px ${font}`, "0");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 300;
      const at = canvas.getContext("2d")!;
      at.font = `${weight} 200px ${font}`;
      at.textBaseline = "alphabetic";
      const box = at.measureText("0");
      at.fillText("0", 50, 250);
      const x =
        50 + (box.actualBoundingBoxRight - box.actualBoundingBoxLeft) / 2;
      const y =
        250 - (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
      return at.getImageData(Math.round(x), Math.round(y), 1, 1).data[3] > 128;
    };
    return {
      text: [
        await crossed(face("--font-sans"), 400),
        await crossed(face("--font-sans"), 700),
      ],
      title: await crossed(face("--font-display"), 800),
      plate: await crossed(face("--font-mono"), 700),
    };
  });
  expect(inked).toEqual({ text: [false, false], title: false, plate: true });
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

  test("the still poster renders from the server with no layout shift", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".bub--answer")).toBeVisible();
    await expect(page.locator(".hero.is-live")).toHaveCount(0);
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
        if (bar.contains(n)) continue;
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
