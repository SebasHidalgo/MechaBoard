import { gzipSync } from "node:zlib";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The relay on the app's domain: PostHog gets the event, never the person's cookies or address.
const { POST } = await import("@/app/senal/[...path]/route");

// As posthog-js sends a batch: gzip of its project key and events.
const batch = (key = "phc_testkey", extra = "") =>
  new Uint8Array(
    gzipSync(JSON.stringify({ api_key: key, batch: [], pad: extra })),
  );
const BODY = batch();
const upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
  async () =>
    new Response('{"status":1}', {
      headers: { "content-type": "application/json" },
    }),
);
const saved = { ...process.env };

const relay = (
  path: string[],
  body: BodyInit = BODY,
  search = "?ip=0&compression=gzip-js",
) =>
  POST(
    new NextRequest(
      `https://www.mechaboard.com/senal/${path.join("/")}${search}`,
      {
        method: "POST",
        body,
        headers: {
          "content-type": "text/plain",
          cookie: "sb-abc-auth-token=secreto; _vercel_jwt=sesion",
          authorization: "Bearer secreto",
          "x-forwarded-for": "190.10.20.30",
          "x-real-ip": "190.10.20.30",
          "x-vercel-forwarded-for": "190.10.20.30",
          "user-agent": "Mozilla/5.0",
          referer: "https://www.mechaboard.com/app?correo=ana@example.com",
        },
      },
    ),
    { params: Promise.resolve({ path }) },
  );

beforeEach(() => {
  upstream.mockClear();
  vi.stubGlobal("fetch", upstream);
  process.env.NEXT_PUBLIC_POSTHOG_KEY = "phc_testkey";
  process.env.VERCEL_ENV = "production";
  delete process.env.NEXT_PUBLIC_ANALYTICS_TEST;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env = { ...saved };
});

describe("the PostHog relay", () => {
  it("sends the event's bytes and type to PostHog, and nothing of the person", async () => {
    const answer = await relay(["e"]);
    expect(answer.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe("https://us.i.posthog.com/e/?ip=0&compression=gzip-js");
    expect([...new Headers(init.headers).keys()]).toEqual(["content-type"]);
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(BODY);
  });

  it("takes a batch sent without compression too", async () => {
    const plain = JSON.stringify({ api_key: "phc_testkey", batch: [] });
    expect((await relay(["e"], plain)).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["for another PostHog project", batch("phc_someone-else"), 403],
    ["that is not a batch", "not json", 400],
    ["that is not gzip", new Uint8Array([0x1f, 0x8b, 1, 2, 3]), 400],
    [
      "too large",
      JSON.stringify({ api_key: "phc_testkey", pad: "x".repeat(1_100_000) }),
      413,
    ],
  ])("refuses a body %s", async (_, body, status) => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await relay(["e"], body)).status).toBe(status);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a small body that unpacks into a large one", async () => {
    const bomb = new Uint8Array(
      gzipSync(
        JSON.stringify({ api_key: "phc_testkey", pad: "x".repeat(20_000_000) }),
      ),
    );
    expect(bomb.byteLength).toBeLessThan(1_000_000);
    expect((await relay(["e"], bomb)).status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    [["flags"]],
    [["s"]],
    [["array", "phc_testkey", "config"]],
    [[".."]],
  ])("relays nothing but events: %j", async (path) => {
    expect((await relay(path)).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["without a key", { NEXT_PUBLIC_POSTHOG_KEY: "" }],
    ["on a preview", { VERCEL_ENV: "preview" }],
  ])("is off %s", async (_, env) => {
    Object.assign(process.env, env);
    expect((await relay(["e"])).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("in the e2e build, answers without sending anything out", async () => {
    process.env.VERCEL_ENV = "";
    process.env.NEXT_PUBLIC_ANALYTICS_TEST = "1";
    expect((await relay(["e"])).status).toBe(200);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("a PostHog that does not answer is the browser's problem only", async () => {
    upstream.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await relay(["e"])).status).toBe(502);
  });
});
