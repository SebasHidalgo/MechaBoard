import { expect, test } from "@playwright/test";
import { brand } from "../../src/lib/brand";

test("landing loads", async ({ page }) => {
  // Ready = the server HTML is parsed and the hero is on screen; no wait on every asset.
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(brand.name);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /¿Ya está\s*mi carro\?/,
  );
});

// E3: «MechaBoard» on the landing; every other page its section first.
test("each tab says where it is", async ({ page }) => {
  for (const [path, title] of [
    ["/privacidad", `Privacidad · ${brand.name}`],
    ["/entrar", `Entrar · ${brand.name}`],
    ["/no-existe", `Página no encontrada · ${brand.name}`],
    ["/dev/error", `Error · ${brand.name}`],
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(title);
  }
  await page.goto("/");
  await expect(page).toHaveTitle(brand.name);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /Software para talleres mecánicos en Costa Rica/,
  );
});

// E3: each page has its own title, so Next's own announcer always has something new to read after a move inside the site.
test("a screen reader hears where a link led", async ({ page }) => {
  await page.goto("/privacidad");
  const said = page.locator("next-route-announcer #__next-route-announcer__");
  await expect(said).toHaveAttribute("aria-live", "assertive");
  await expect(said).toHaveText("");
  await page
    .getByRole("link", { name: "Volver al inicio", exact: true })
    .click();
  await expect(page).toHaveURL(/\/$/);
  // Next reads the new title, or the h1 while the new title is not in the head yet.
  await expect(said).toHaveText(
    new RegExp(`^(${brand.name}|¿Ya está\\s*mi carro\\?)$`),
  );
  // One voice: the app's own announcer, which read the h1 while every title was the same, is gone.
  await expect(page.locator("[data-route-announcer]")).toHaveCount(0);
});

// E2: the head points at E's icons, and every one of them is served.
test("the browser and the phone find E's icons", async ({ page, request }) => {
  await page.goto("/");
  const head = page.locator("head");
  const hrefs = await head
    .locator(
      'link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]',
    )
    .evaluateAll((links) => links.map((l) => l.getAttribute("href") ?? ""));
  expect(hrefs.some((h) => h.includes("icon.svg"))).toBe(true);
  expect(hrefs.some((h) => h.includes("apple-icon.png"))).toBe(true);
  expect(hrefs.some((h) => h.includes("manifest"))).toBe(true);
  for (const href of [...hrefs, "/favicon.ico", "/icons/maskable-512.png"])
    expect((await request.get(href)).status(), href).toBe(200);
  await expect(head.locator('meta[name="theme-color"]')).toHaveCount(1);
});
