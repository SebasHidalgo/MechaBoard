import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SENTRY_TUNNEL } from "@/lib/monitoring";

// The browser's error reports reach Sentry through the app: never the person's address or cookies.
const { POST } = await import("@/app/senal/errores/route");

const DSN = "https://publickey@o1.ingest.us.sentry.io/4507";
const envelope = (dsn = DSN, extra = "") =>
  `${JSON.stringify({ event_id: "abc", dsn })}\n{"type":"event"}\n{"message":"boom"}${extra}`;
const upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
  async () =>
    new Response('{"id":"abc"}', {
      headers: {
        "content-type": "application/json",
        "x-sentry-rate-limits": "60:error",
        "set-cookie": "sentry=1",
      },
    }),
);
const saved = { ...process.env };
const send = (body: string) =>
  POST(
    new NextRequest(`https://www.mechaboard.com${SENTRY_TUNNEL}`, {
      method: "POST",
      body,
      headers: {
        "content-type": "text/plain;charset=UTF-8",
        cookie: "sb-abc-auth-token=secreto",
        "x-forwarded-for": "190.10.20.30",
        "x-vercel-forwarded-for": "190.10.20.30",
        "user-agent": "Mozilla/5.0",
        referer: "https://www.mechaboard.com/app?correo=ana@example.com",
        origin: "https://www.mechaboard.com",
      },
    }),
  );

beforeEach(() => {
  upstream.mockClear();
  vi.stubGlobal("fetch", upstream);
  process.env.NEXT_PUBLIC_SENTRY_DSN = DSN;
  process.env.VERCEL_ENV = "production";
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env = { ...saved };
});

describe("the Sentry relay", () => {
  it("sends the envelope alone to the project's ingest, and answers with Sentry's limits", async () => {
    const answer = await send(envelope());
    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-sentry-rate-limits")).toBe("60:error");
    expect(answer.headers.get("set-cookie")).toBeNull();
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe(
      "https://o1.ingest.us.sentry.io/api/4507/envelope/?sentry_key=publickey&sentry_version=7",
    );
    expect(Object.fromEntries(new Headers(init.headers))).toEqual({
      "content-type": "application/x-sentry-envelope",
    });
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe(envelope());
  });

  it("refuses an envelope for another project", async () => {
    expect(
      (await send(envelope("https://other@o2.ingest.sentry.io/9"))).status,
    ).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["not an envelope", "boom"],
    ["too large", envelope(DSN, "x".repeat(300_000))],
  ])("refuses a body %s", async (_, body) => {
    expect([400, 413]).toContain((await send(body)).status);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["without a DSN", { NEXT_PUBLIC_SENTRY_DSN: "" }],
    ["off Vercel", { VERCEL_ENV: "" }],
  ])("is off %s", async (_, env) => {
    Object.assign(process.env, env);
    expect((await send(envelope())).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("a Sentry that does not answer is the browser's problem only", async () => {
    upstream.mockRejectedValueOnce(new Error("offline"));
    expect((await send(envelope())).status).toBe(502);
  });
});
