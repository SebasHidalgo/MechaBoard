import { gunzipSync } from "node:zlib";
import { type Request, expect, test } from "@playwright/test";

// PostHog runs here as in production (NEXT_PUBLIC_ANALYTICS_TEST), its relay answering locally.
const EVENTS = /\/senal\/e\/?(\?|$)/;

// PostHog drops automated browsers (webdriver, a headless name): these pages are opened as a person would.
test.use({
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
    });
    Object.defineProperty(Navigator.prototype, "userAgentData", {
      get: () => undefined,
    });
  });
});

const eventsIn = (request: Request) => {
  const raw = request.postDataBuffer() ?? Buffer.alloc(0);
  const text =
    raw[0] === 0x1f && raw[1] === 0x8b
      ? gunzipSync(raw).toString("utf8")
      : raw.toString("utf8");
  return (JSON.parse(text) as { batch: Sent[] }).batch;
};
type Sent = {
  uuid: string;
  event: string;
  properties: Record<string, unknown>;
};

test("page views reach the relay with no cookie, nothing stored and nothing personal", async ({
  page,
  context,
}) => {
  const sent: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && EVENTS.test(r.url())) sent.push(r);
  });
  await page.goto("/?correo=ana.perez@example.com");
  await expect.poll(() => sent.length, { timeout: 15_000 }).toBeGreaterThan(0);
  await page
    .locator("footer")
    .getByRole("link", { name: "Aviso de privacidad" })
    .click();
  await expect(page).toHaveURL(/\/privacidad$/);
  await expect
    .poll(
      () =>
        sent
          .flatMap(eventsIn)
          .filter((e) => e.event === "$pageview")
          .map((e) => new URL(String(e.properties.$current_url)).pathname),
      { timeout: 15_000 },
    )
    .toEqual(["/", "/privacidad"]);

  const events = sent.flatMap(eventsIn);
  const all = JSON.stringify(events);
  expect(all).not.toContain("ana.perez");
  expect(all).not.toContain("correo=");
  for (const e of events) expect(e.properties.$geoip_disable).toBe(true);
  // The SDK's own requests go out with keepalive, whose answers Playwright does not report: one more by hand.
  const raw = sent[0].postDataBuffer() ?? Buffer.alloc(0);
  const ours = String(
    (JSON.parse(gunzipSync(raw).toString("utf8")) as { api_key: string })
      .api_key,
  );
  const answers = await page.evaluate(
    (key) =>
      Promise.all(
        [key, "phc_someone-else"].map((k) =>
          fetch("/senal/e", {
            method: "POST",
            body: JSON.stringify({ api_key: k, batch: [] }),
          }).then((r) => r.status),
        ),
      ),
    ours,
  );
  expect(answers).toEqual([200, 403]);

  expect(await context.cookies()).toEqual([]);
  const stored = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  // PostHog keeps everything in the page's memory; the loader's keys exist only off production (tests/unit/loader.test.ts).
  expect(stored.filter((k) => !k.startsWith("mb-loader"))).toEqual([]);
});

test("each batch is posted once, straight to the relay", async ({ page }) => {
  const sent: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && EVENTS.test(r.url())) sent.push(r);
  });
  await page.goto("/");
  await expect.poll(() => sent.length, { timeout: 15_000 }).toBeGreaterThan(0);
  await page
    .locator("footer")
    .getByRole("link", { name: "Aviso de privacidad" })
    .click();
  await expect
    .poll(
      () =>
        sent
          .flatMap(eventsIn)
          .some(
            (e) =>
              e.event === "$pageview" &&
              String(e.properties.$current_url).endsWith("/privacidad"),
          ),
      { timeout: 15_000 },
    )
    .toBe(true);
  // A redirect would post the same batch again a moment later.
  await page.waitForTimeout(3_000);

  expect(sent.map((r) => new URL(r.url()).pathname)).toEqual(
    sent.map(() => "/senal/e"),
  );
  expect(sent.filter((r) => r.redirectedFrom())).toEqual([]);
  const ids = sent.flatMap(eventsIn).map((e) => e.uuid);
  expect(ids).toEqual([...new Set(ids)]);
});

test("a browser that asks not to be followed sends nothing", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "globalPrivacyControl", {
      get: () => true,
    }),
  );
  const sent: string[] = [];
  page.on("request", (r) => {
    if (EVENTS.test(r.url())) sent.push(r.url());
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(4_000);
  expect(sent).toEqual([]);
});
