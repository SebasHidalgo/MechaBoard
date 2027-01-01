import {
  test as base,
  type BrowserContextOptions,
  type TestInfo,
} from "@playwright/test";
import { setTimeout } from "node:timers/promises";
import { leavesAnswered } from "./leaving";
import { followsLive } from "./live";
import { clearOfMidnight } from "./midnight";
import { sheetsStill } from "./sheet";
import { testIp } from "./unique";

export { expect } from "@playwright/test";

const ownIp = (o?: BrowserContextOptions): BrowserContextOptions => ({
  ...o,
  extraHTTPHeaders: {
    ...o?.extraHTTPHeaders,
    "x-forwarded-for": testIp(base.info().parallelIndex),
  },
});

// The server's clock cannot be set: a test starts where «hoy» stays one day to its end, the wait outside its own time.
export const oneDay: [
  (args: object, provide: () => Promise<void>, info: TestInfo) => Promise<void>,
  { auto: true; timeout: number },
] = [
  async ({}, provide, info) => {
    await setTimeout(clearOfMidnight(info.timeout));
    await provide();
  },
  { auto: true, timeout: 150_000 },
];

// Each test, and each context it opens, its own client IP, as each person has: the sign-in limit counts codes per IP (src/server/modules/signin/limit.ts).
export const test = base.extend<{ closesContexts: void; oneDay: void }, object>(
  {
    extraHTTPHeaders: async ({ extraHTTPHeaders }, provide) => {
      await provide(ownIp({ extraHTTPHeaders }).extraHTTPHeaders);
    },
    oneDay,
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
        const webkit = browser.browserType().name() === "webkit";
        browser.newContext = async (o) => {
          const context = await newContext(ownIp(o));
          if (webkit) context.on("page", leavesAnswered);
          context.on("page", sheetsStill);
          context.on("page", followsLive);
          return context;
        };
        browser.newPage = (o) => newPage(ownIp(o));
        await provide(browser);
      },
      { scope: "worker" },
    ],
  },
);
