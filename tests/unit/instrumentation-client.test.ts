import { afterEach, describe, expect, it, vi } from "vitest";

// The browser's start (src/instrumentation-client.ts): page views from the first page, never a customer's receipt (F2-J).
const started = vi.hoisted(() => ({ count: 0 }));
vi.mock("@sentry/nextjs", () => ({ init: () => {} }));
vi.mock("@/lib/analytics-browser", async (original) => ({
  ...(await original<typeof import("@/lib/analytics-browser")>()),
  browserAnalytics: async () => {
    started.count++;
  },
}));

async function startAt(pathname: string) {
  vi.resetModules();
  started.count = 0;
  vi.stubGlobal("location", { pathname });
  await import("@/instrumentation-client");
  return started.count;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the browser's start", () => {
  it("counts the landing's visit", async () => {
    expect(await startAt("/")).toBe(1);
  });

  it("never counts a customer's receipt, so its token reaches no third party", async () => {
    expect(
      await startAt("/r/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG"),
    ).toBe(0);
  });

  it("leaves the shop's pages to the person's own start", async () => {
    expect(await startAt("/app/recepciones")).toBe(0);
  });
});
