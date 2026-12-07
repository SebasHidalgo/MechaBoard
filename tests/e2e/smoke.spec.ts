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

// E2: «MechaBoard» in the tab on every page, the landing's description unchanged.
test("the tab says the product's name on every page", async ({ page }) => {
  for (const path of ["/privacidad", "/entrar", "/no-existe"]) {
    await page.goto(path);
    await expect(page).toHaveTitle(brand.name);
  }
  await page.goto("/");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /Software para talleres mecánicos en Costa Rica/,
  );
});

// E2: the title never changes, so a move inside the app is read out by the new page's h1.
test("a screen reader hears where a link led", async ({ page }) => {
  await page.goto("/privacidad");
  const said = page.locator("[data-route-announcer]");
  await expect(said).toHaveText("");
  await page
    .getByRole("link", { name: "Volver al inicio", exact: true })
    .click();
  await expect(page).toHaveURL(/\/$/);
  await expect(said).toHaveAttribute("aria-live", "assertive");
  await expect(said).toHaveText(/¿Ya está\s*mi carro\?/);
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
