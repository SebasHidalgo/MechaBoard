import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { SENTRY_OPTIONS, sentryEnvironment } from "@/lib/monitoring";

const scrubEvent = SENTRY_OPTIONS.beforeSend;

// What may reach Sentry: no personal data, no request data, the person only as their id.
const TOKEN = "Kx3pQ9vLm2Rt7Ws4Yz8Bn1Cd6Fg0Hj5KaLb2Mc3Nd4";
const PERSONAL = [
  ["an email", "ana.perez@example.com"],
  ["a phone", "8123-4567"],
  ["a sign-in code", "482913"],
  ["a token", TOKEN],
  ["an IPv4 address", "190.10.20.30"],
  ["an IPv6 address", "2001:db8:85a3::8a2e:370:7334"],
] as const;

const eventWith = (value: string): ErrorEvent => ({
  type: undefined,
  message: `failed for ${value}`,
  exception: { values: [{ type: "Error", value: `boom ${value}` }] },
  extra: { detail: { nested: [`see ${value}`] } },
  contexts: { app: { note: `about ${value}` } },
  tags: { note: `about ${value}` },
  breadcrumbs: [{ message: `clicked ${value}` }],
  request: {
    url: `https://www.mechaboard.com/invitacion/${TOKEN}?email=${value}`,
    query_string: `email=${value}`,
    cookies: { sb: value },
    headers: { "x-forwarded-for": value },
    data: { email: value },
  },
  user: { id: "p-1", email: value, ip_address: value, username: value },
});

describe("an event on its way to Sentry", () => {
  it.each(PERSONAL)("carries no %s anywhere", (_, value) => {
    const sent = JSON.stringify(scrubEvent(eventWith(value)));
    expect(sent).not.toContain(value);
  });

  it("keeps no request body, cookies, headers or query string: the path only, its tokens hidden", () => {
    const { request } = scrubEvent(eventWith("x@y.cr"))!;
    expect(request).toEqual({
      url: "https://www.mechaboard.com/invitacion/<token>",
    });
  });

  it("keeps the person only as their profile id, and no breadcrumbs", () => {
    const sent = scrubEvent(eventWith("x@y.cr"))!;
    expect(sent.user).toEqual({ id: "p-1" });
    expect(sent.breadcrumbs).toBeUndefined();
  });

  it("keeps the codes people quote: the error id and Next's digest", () => {
    const sent = scrubEvent({
      type: undefined,
      tags: {
        error_id: "K7Q2MZ",
        digest: "2093815731",
        event: "action.failed",
      },
    })!;
    expect(sent.tags).toEqual({
      error_id: "K7Q2MZ",
      digest: "2093815731",
      event: "action.failed",
    });
  });
});

describe("Sentry's environment", () => {
  it.each([
    [
      { dsn: "https://k@o1.ingest.us.sentry.io/1", env: "production" },
      "production",
    ],
    [{ dsn: "https://k@o1.ingest.us.sentry.io/1", env: "preview" }, "preview"],
    [{ dsn: "https://k@o1.ingest.us.sentry.io/1", env: "development" }, null],
    [{ dsn: "https://k@o1.ingest.us.sentry.io/1", env: undefined }, null],
    [{ dsn: "", env: "production" }, null],
    [{ dsn: undefined, env: "production" }, null],
  ])("%j is %s: on Vercel only, and only with a DSN", (given, expected) => {
    expect(sentryEnvironment(given.dsn, given.env)).toBe(expected);
  });
});

describe("addresses in an event", () => {
  it("lose their query and fragment, in the request and in every stack frame", () => {
    const page = `https://www.mechaboard.com/entrar?correo=ana.perez@example.com#t=${TOKEN}`;
    const sent = scrubEvent({
      type: undefined,
      request: { url: page },
      exception: {
        values: [
          {
            type: "Error",
            value: "boom",
            stacktrace: {
              frames: [
                { filename: page, abs_path: page, function: "inline" },
                { filename: "app:///_next/static/chunks/a.js", lineno: 1 },
              ],
            },
          },
        ],
      },
    })!;
    const text = JSON.stringify(sent);
    for (const gone of ["correo", "ana.perez", "#t=", TOKEN])
      expect(text).not.toContain(gone);
    expect(sent.request).toEqual({ url: "https://www.mechaboard.com/entrar" });
    expect(sent.exception!.values![0].stacktrace!.frames).toEqual([
      {
        filename: "https://www.mechaboard.com/entrar",
        abs_path: "https://www.mechaboard.com/entrar",
        function: "inline",
      },
      { filename: "app:///_next/static/chunks/a.js", lineno: 1 },
    ]);
  });
});

describe("Sentry sends errors only", () => {
  const named = (...names: string[]) => names.map((name) => ({ name }));
  it("drops the browser's and the server's sessions, and its own counts of dropped events", () => {
    const kept = SENTRY_OPTIONS.integrations(
      named(
        "GlobalHandlers",
        "BrowserSession",
        "LinkedErrors",
        "ProcessSession",
      ),
    ).map((i) => i.name);
    expect(kept).toEqual(["GlobalHandlers", "LinkedErrors"]);
    expect(SENTRY_OPTIONS.sendClientReports).toBe(false);
    expect(SENTRY_OPTIONS.tracePropagationTargets).toEqual([]);
  });
});
