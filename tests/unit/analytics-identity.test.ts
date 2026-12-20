import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The browser's PostHog, as the shop's pages start it: with the person and the shop already known.
const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  reset: vi.fn(),
  register: vi.fn(),
}));
vi.mock("posthog-js", () => ({ default: posthog }));

const load = async () => {
  vi.resetModules();
  return import("@/lib/analytics-browser");
};

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
  vi.stubEnv("NEXT_PUBLIC_ANALYTICS_TEST", "1");
  for (const f of Object.values(posthog)) f.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("PostHog in the browser", () => {
  it("starts as the signed-in person, so the first page view is theirs, with no $identify", async () => {
    const { browserAnalytics } = await load();
    await browserAnalytics({ profileId: "p-1", shopId: "s-1" });
    const [, config] = posthog.init.mock.calls[0];
    expect(config.bootstrap).toEqual({
      distinctID: "p-1",
      isIdentifiedID: true,
    });
    // The shop is on every event from the first page view (it fires after `loaded`), with no $groupidentify.
    config.loaded(posthog);
    expect(posthog.register).toHaveBeenCalledWith({ $groups: { shop: "s-1" } });
  });

  it("signed out, starts with no one", async () => {
    const { browserAnalytics } = await load();
    await browserAnalytics();
    const [, config] = posthog.init.mock.calls[0];
    expect(config.bootstrap).toBeUndefined();
    expect(config.loaded).toBeUndefined();
  });

  it("starts once: a later call keeps the first start", async () => {
    const { browserAnalytics } = await load();
    await browserAnalytics();
    await browserAnalytics({ profileId: "p-1", shopId: "s-1" });
    expect(posthog.init).toHaveBeenCalledTimes(1);
  });

  it("the shop's pages wait for the person; every other page starts at once", async () => {
    const { waitsForPerson } = await load();
    for (const path of ["/app", "/app/ajustes", "/app/ajustes/equipo"])
      expect(waitsForPerson(path), path).toBe(true);
    for (const path of [
      "/",
      "/privacidad",
      "/entrar",
      "/apple",
      "/sin-taller",
      "/rr",
    ])
      expect(waitsForPerson(path), path).toBe(false);
  });

  it("a customer's receipt counts nothing: the customer is no user of the app (F2-J)", async () => {
    const { countsVisits } = await load();
    for (const path of ["/r/abc", "/r/abc/fotos/1"])
      expect(countsVisits(path), path).toBe(false);
    for (const path of ["/", "/app", "/privacidad", "/rr"])
      expect(countsVisits(path), path).toBe(true);
  });

  it("signing out forgets the person and the device at once: a shared computer's next visitor is new", async () => {
    const { browserAnalytics, forgetPerson } = await load();
    await browserAnalytics({ profileId: "p-1", shopId: "s-1" });
    forgetPerson();
    expect(posthog.reset).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("once started, it is at hand at once, for a page view about to be captured", async () => {
    const { browserAnalytics, startedAnalytics } = await load();
    expect(startedAnalytics()).toBeNull();
    await browserAnalytics();
    expect(startedAnalytics()).toBe(posthog);
  });

  it("off production, nothing starts and nothing is forgotten", async () => {
    vi.stubEnv("NEXT_PUBLIC_ANALYTICS_TEST", "");
    const { browserAnalytics, forgetPerson } = await load();
    expect(
      await browserAnalytics({ profileId: "p-1", shopId: "s-1" }),
    ).toBeNull();
    forgetPerson();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.reset).not.toHaveBeenCalled();
  });
});
