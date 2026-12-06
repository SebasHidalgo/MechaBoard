import { expect, test, type Page } from "@playwright/test";
import { PILOT_SENT_COOKIE } from "../../src/lib/pilot";
import { toast } from "../support/toasts";

// The server's toast before the scripts (a slow phone): what the person did with it holds once they arrive.
const SENT = "Recibimos su solicitud.";

async function withScriptsHeld(page: Page) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/_next/static/chunks/**/*.js", async (route) => {
    await held;
    await route.continue();
  });
  // The sender's browser: the sent state shows only beside its cookie.
  await page.context().addCookies([
    {
      name: PILOT_SENT_COOKIE,
      value: "1",
      url: test.info().project.use.baseURL!,
    },
  ]);
  await page.goto("/?enviado=1#demo", { waitUntil: "commit" });
  const seed = toast(page, "status", SENT);
  await expect(seed).toBeVisible();
  return { seed, release };
}

// Once the scripts run (the store's toaster exists), the toast never shows during the next 3 s.
async function neverBack(page: Page) {
  await expect(page.locator("[data-toaster]")).toBeAttached({
    timeout: 30_000,
  });
  const seen: number[] = [];
  for (let i = 0; i < 15; i++) {
    seen.push(await toast(page, "status", SENT).count());
    await page.waitForTimeout(200);
  }
  expect(Math.max(...seen)).toBe(0);
}

test("a toast closed before the scripts arrive stays closed", async ({
  page,
}) => {
  const { seed, release } = await withScriptsHeld(page);
  // The visible close is the checkbox's label (the checkbox itself is for screen readers).
  await page.locator("[data-toast-seed] label").click();
  await expect(seed).toBeHidden();
  release();
  await neverBack(page);
});

test("a success that timed out before the scripts arrive does not come back", async ({
  page,
}) => {
  const { seed, release } = await withScriptsHeld(page);
  // The seed's own CSS timer: 5 s.
  await page.waitForTimeout(5_500);
  await expect(seed).toBeHidden();
  release();
  await neverBack(page);
});

test("with reduced motion, the seed still reads for its 5 s, then hides", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { seed, release } = await withScriptsHeld(page);
  await page.waitForTimeout(3_500);
  await expect(seed).toBeVisible();
  await expect(seed).toBeHidden({ timeout: 3_000 });
  release();
  await neverBack(page);
});
