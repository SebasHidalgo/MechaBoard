import { gunzipSync } from "node:zlib";
// Loaded with the file: a test's five seconds are for the test.
import "posthog-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The server's PostHog with its transport mocked: ids only, production only, never against the browser's wish.
const later: (() => unknown)[] = [];
const requestHeaders = new Headers();
vi.mock("next/server", () => ({
  after: (task: () => unknown) => later.push(task),
}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

const PERSON = "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70";
const SHOP = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const KEY = "phc_testkey0123456789";
const sent: Record<string, unknown>[] = [];
const decode = async (raw: string | Uint8Array | Blob) => {
  const bytes =
    raw instanceof Blob
      ? new Uint8Array(await raw.arrayBuffer())
      : typeof raw === "string"
        ? new TextEncoder().encode(raw)
        : raw;
  return bytes[0] === 0x1f && bytes[1] === 0x8b
    ? gunzipSync(bytes).toString("utf8")
    : new TextDecoder().decode(bytes);
};
const posthog = vi.fn(async (_url: string, init: RequestInit) => {
  const body = JSON.parse(
    await decode(init.body as string | Uint8Array | Blob),
  ) as { batch?: Record<string, unknown>[] };
  sent.push(...(body.batch ?? [body]));
  return new Response("{}", { status: 200 });
});
const saved = { ...process.env };

// The module keeps its client: each case starts it again from its own environment.
const start = async (env: Record<string, string>) => {
  Object.assign(process.env, env);
  vi.resetModules();
  return (await import("@/server/analytics")).track;
};
const run = async () => {
  for (const task of later.splice(0)) await task();
};

beforeEach(() => {
  sent.length = 0;
  later.length = 0;
  posthog.mockClear();
  vi.stubGlobal("fetch", posthog);
  delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
  delete process.env.VERCEL_ENV;
  for (const k of [...requestHeaders.keys()]) requestHeaders.delete(k);
});
afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...saved };
});

const PRODUCTION = { NEXT_PUBLIC_POSTHOG_KEY: KEY, VERCEL_ENV: "production" };

describe("product events from the server", () => {
  it("a shop created is one event by the person's id, with the shop as a group, and nothing personal", async () => {
    const track = await start(PRODUCTION);
    await track("shop_created", { profileId: PERSON, shopId: SHOP });
    await run();
    expect(sent).toHaveLength(1);
    const [event] = sent;
    expect(event.event).toBe("shop_created");
    expect(event.distinct_id).toBe(PERSON);
    const properties = event.properties as Record<string, unknown>;
    expect(properties.$groups).toEqual({ shop: SHOP });
    expect(properties.$geoip_disable).toBe(true);
    expect(properties).not.toHaveProperty("$ip");
    expect(JSON.stringify(event)).not.toMatch(/@|\$set/);
    expect(String(posthog.mock.calls[0][0])).toMatch(
      /^https:\/\/us\.i\.posthog\.com\//,
    );
  });

  it("a pilot request sent belongs to no one: a personless event", async () => {
    const track = await start(PRODUCTION);
    await track("pilot_form_sent");
    await run();
    const [event] = sent;
    expect(event.event).toBe("pilot_form_sent");
    expect(event.options).toEqual({ process_person_profile: false });
  });

  it("only the properties named for an event go with it", async () => {
    const track = await start(PRODUCTION);
    await track("sign_in_completed", { profileId: PERSON }, { method: "code" });
    await run();
    expect((sent[0].properties as Record<string, unknown>).method).toBe("code");
  });

  it.each([
    ["Do Not Track", "dnt"],
    ["Global Privacy Control", "sec-gpc"],
  ])("sends nothing when the browser asks for %s", async (_, header) => {
    const track = await start(PRODUCTION);
    requestHeaders.set(header, "1");
    await track("shop_created", { profileId: PERSON, shopId: SHOP });
    await run();
    expect(later).toEqual([]);
    expect(posthog).not.toHaveBeenCalled();
  });

  it.each([
    [{ VERCEL_ENV: "production" }],
    [{ NEXT_PUBLIC_POSTHOG_KEY: KEY }],
    [{ NEXT_PUBLIC_POSTHOG_KEY: KEY, VERCEL_ENV: "preview" }],
  ])("sends nothing without a key, or off production: %j", async (env) => {
    const track = await start(env);
    await track("shop_created", { profileId: PERSON, shopId: SHOP });
    await run();
    expect(later).toEqual([]);
    expect(posthog).not.toHaveBeenCalled();
  });

  it("a failed send never reaches the person", async () => {
    const track = await start(PRODUCTION);
    posthog.mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    await track("shop_created", { profileId: PERSON, shopId: SHOP });
    await expect(run()).resolves.toBeUndefined();
    posthog.mockReset();
  });
});
