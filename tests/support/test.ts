import { test as base, type BrowserContextOptions } from "@playwright/test";

export { expect } from "@playwright/test";

const octet = () => Math.floor(Math.random() * 250) + 1;
const ip = () => `10.${octet()}.${octet()}.${octet()}`;
const ownIp = (o?: BrowserContextOptions): BrowserContextOptions => ({
  ...o,
  extraHTTPHeaders: { ...o?.extraHTTPHeaders, "x-forwarded-for": ip() },
});

// Each test, and each context it opens, its own client IP, as each person has: the sign-in limit counts codes per IP (src/server/modules/signin/limit.ts).
export const test = base.extend<{ closesContexts: void }, object>({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, provide) => {
    await provide(ownIp({ extraHTTPHeaders }).extraHTTPHeaders);
  },
  // Every context a test opens closes after it, pass or fail; one a beforeAll opens is its afterAll's.
  closesContexts: [
    async ({ browser }, provide) => {
      const before = new Set(browser.contexts());
      await provide();
      await Promise.all(
        browser
          .contexts()
          .filter((c) => !before.has(c))
          .map((c) => c.close()),
      );
    },
    { auto: true },
  ],
  browser: [
    async ({ browser }, provide) => {
      const newContext = browser.newContext.bind(browser);
      const newPage = browser.newPage.bind(browser);
      browser.newContext = (o) => newContext(ownIp(o));
      browser.newPage = (o) => newPage(ownIp(o));
      await provide(browser);
    },
    { scope: "worker" },
  ],
});
