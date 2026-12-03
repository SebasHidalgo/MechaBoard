import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The daily call that runs the retention jobs: only Vercel Cron, which signs it with CRON_SECRET.
type Counts = {
  pilotRequests: number;
  shopInvitations: number;
  codeRequests: number;
  accounts: number;
};
const job = vi.fn<(now: Date) => Promise<Counts>>();
vi.mock("@/server/modules/retention", () => ({
  runRetention: (now: Date) => job(now),
}));
// Outside Next there is no request to wait for; each call must still ask for a fresh answer.
const connection = vi.hoisted(() => vi.fn(async () => {}));
// Work the route leaves for after its answer, run by the test as Vercel would.
const later = vi.hoisted(() => [] as (() => unknown)[]);
const after = vi.hoisted(() =>
  vi.fn((task: () => unknown) => later.push(task)),
);
vi.mock("next/server", async (actual) => ({
  ...(await actual<typeof import("next/server")>()),
  connection,
  after,
}));
// Sentry Crons: what was checked in, and when the check-ins were sent.
const sentry = vi.hoisted(() => ({
  order: [] as string[],
  withMonitor: vi.fn(),
  flush: vi.fn(),
  captureMessage: vi.fn(),
}));
vi.mock("@sentry/nextjs", async (actual) => ({
  ...(await actual<typeof import("@sentry/nextjs")>()),
  withMonitor: sentry.withMonitor,
  flush: sentry.flush,
  captureMessage: sentry.captureMessage,
}));
const { GET } = await import("@/app/cron/retencion/route");
const Sentry = await import("@sentry/nextjs");

const SECRET = "s3cr3t-0123456789abcdef0123456789abcdef";
const saved = { ...process.env };
const call = (authorization?: string) =>
  GET(
    new NextRequest("https://www.mechaboard.com/cron/retencion", {
      headers: authorization ? { authorization } : {},
    }),
  );
// A new server instance: what one run sends never depends on the runs before it.
const freshCall = async () => {
  vi.resetModules();
  const route = await import("@/app/cron/retencion/route");
  return () =>
    route.GET(new NextRequest("https://www.mechaboard.com/cron/retencion"));
};
const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  crons: { path: string; schedule: string }[];
};

beforeEach(() => {
  job.mockReset();
  job.mockImplementation(async () => {
    sentry.order.push("job");
    return {
      pilotRequests: 3,
      shopInvitations: 1,
      codeRequests: 4,
      accounts: 2,
    };
  });
  connection.mockClear();
  after.mockClear();
  later.length = 0;
  sentry.order.length = 0;
  sentry.withMonitor.mockReset();
  sentry.withMonitor.mockImplementation(
    async (slug: string, run: () => Promise<unknown>) => {
      sentry.order.push(`in_progress ${slug}`);
      try {
        const done = await run();
        sentry.order.push("ok");
        return done;
      } catch (e) {
        sentry.order.push("error");
        throw e;
      }
    },
  );
  sentry.captureMessage.mockReset();
  sentry.captureMessage.mockImplementation((event: string) => {
    sentry.order.push(`captured ${event}`);
    return "id";
  });
  sentry.flush.mockReset();
  // Sent only after a real wait: a route that does not wait for it answers before "flushed".
  sentry.flush.mockImplementation(async () => {
    await new Promise((done) => setTimeout(done, 20));
    sentry.order.push("flushed");
    return true;
  });
  process.env.CRON_SECRET = SECRET;
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  process.env = { ...saved };
  vi.restoreAllMocks();
});

describe("the retention job's route", () => {
  it("runs the job when Vercel Cron signs the call, and answers with the count only", async () => {
    const answer = await call(`Bearer ${SECRET}`);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      deleted: {
        pilotRequests: 3,
        shopInvitations: 1,
        codeRequests: 4,
        accounts: 2,
      },
    });
    expect(job).toHaveBeenCalledTimes(1);
    expect(job.mock.calls[0][0]).toBeInstanceOf(Date);
  });

  it.each([
    ["unsigned", undefined],
    ["with another secret", "Bearer not-the-secret"],
    ["with the secret alone", SECRET],
    ["with a longer one", `Bearer ${SECRET}x`],
  ])("refuses a call %s", async (_, authorization) => {
    expect((await call(authorization)).status).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  it("without CRON_SECRET, refuses every call: the job is off", async () => {
    delete process.env.CRON_SECRET;
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  it("on production without CRON_SECRET, each call is a failure, so Sentry tells that nothing is deleted", async () => {
    delete process.env.CRON_SECRET;
    process.env.VERCEL_ENV = "production";
    const failures: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      failures.push(String(line));
    });
    expect((await call()).status).toBe(401);
    expect(failures.map((l) => JSON.parse(l).event)).toEqual([
      "job.unconfigured",
    ]);
    expect(job).not.toHaveBeenCalled();
  });

  it("on production without CRON_SECRET, one run is one Sentry event, and nothing else is sent for it", async () => {
    delete process.env.CRON_SECRET;
    process.env.VERCEL_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const exception = vi.spyOn(Sentry, "captureException");
    const unconfigured = await freshCall();
    expect((await unconfigured()).status).toBe(401);
    expect(sentry.order).toEqual(["captured job.unconfigured"]);
    expect(exception).not.toHaveBeenCalled();
    expect(sentry.withMonitor).not.toHaveBeenCalled();
  });

  it("every unconfigured run reports again, so an issue marked resolved regresses on the next one", async () => {
    delete process.env.CRON_SECRET;
    process.env.VERCEL_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unconfigured = await freshCall();
    for (const day of [1, 2, 3]) {
      expect((await unconfigured()).status).toBe(401);
      expect(sentry.captureMessage).toHaveBeenCalledTimes(day);
    }
  });

  it("an unconfigured run answers at once, and its event leaves after the answer, before the function stops", async () => {
    delete process.env.CRON_SECRET;
    process.env.VERCEL_ENV = "production";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unconfigured = await freshCall();
    expect((await unconfigured()).status).toBe(401);
    expect(sentry.flush).not.toHaveBeenCalled();
    expect(later).toHaveLength(1);
    await Promise.all(later.map((task) => task()));
    expect(sentry.flush).toHaveBeenCalledWith(2000);
    expect(sentry.order).toEqual(["captured job.unconfigured", "flushed"]);
  });

  it("a refused call never reaches Sentry: only its log line", async () => {
    process.env.VERCEL_ENV = "production";
    for (const authorization of [undefined, "Bearer otro"])
      expect((await call(authorization)).status).toBe(401);
    expect(sentry.captureMessage).not.toHaveBeenCalled();
    expect(sentry.flush).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("is scheduled once a day, the most Vercel's Hobby plan runs", () => {
    expect(crons).toEqual([{ path: "/cron/retencion", schedule: "0 9 * * *" }]);
  });

  it("no answer may be cached: a cached one would end Vercel's run with no log", async () => {
    for (const authorization of [`Bearer ${SECRET}`, undefined])
      expect((await call(authorization)).headers.get("cache-control")).toBe(
        "no-store",
      );
  });

  it("asks for a fresh answer on every call, before anything else", async () => {
    await call();
    await call(`Bearer ${SECRET}`);
    expect(connection).toHaveBeenCalledTimes(2);
    expect(connection.mock.invocationCallOrder[1]).toBeLessThan(
      job.mock.invocationCallOrder[0],
    );
  });
});

describe("the job checks in to Sentry Crons", () => {
  it("on production: in progress, then ok, sent before the answer leaves", async () => {
    process.env.VERCEL_ENV = "production";
    const answer = await call(`Bearer ${SECRET}`);
    expect(answer.status).toBe(200);
    expect(sentry.order).toEqual([
      "in_progress pilot-retention",
      "job",
      "ok",
      "flushed",
    ]);
  });

  it("creates its monitor from code, on vercel.json's schedule, missed only once the hour Hobby fires in is over", async () => {
    process.env.VERCEL_ENV = "production";
    await call(`Bearer ${SECRET}`);
    const [slug, , config] = sentry.withMonitor.mock.calls[0];
    expect(slug).toBe("pilot-retention");
    expect(config).toMatchObject({
      schedule: { type: "crontab", value: crons[0].schedule },
      timezone: "UTC",
      failureIssueThreshold: 1,
    });
    expect(config.checkinMargin).toBeGreaterThanOrEqual(60);
    expect(config.maxRuntime).toBeGreaterThan(0);
  });

  it("a failed job checks in as an error, still sent before the function ends", async () => {
    process.env.VERCEL_ENV = "production";
    job.mockImplementation(async () => {
      sentry.order.push("job");
      throw new Error("database down");
    });
    await expect(call(`Bearer ${SECRET}`)).rejects.toThrow("database down");
    expect(sentry.order).toEqual([
      "in_progress pilot-retention",
      "job",
      "error",
      "flushed",
    ]);
  });

  it.each([["preview"], ["development"], [undefined]])(
    "VERCEL_ENV %s: the job runs and nothing checks in",
    async (env) => {
      if (env) process.env.VERCEL_ENV = env;
      else delete process.env.VERCEL_ENV;
      expect((await call(`Bearer ${SECRET}`)).status).toBe(200);
      expect(job).toHaveBeenCalledTimes(1);
      expect(sentry.withMonitor).not.toHaveBeenCalled();
      expect(sentry.flush).not.toHaveBeenCalled();
    },
  );

  it("the secret is still checked first: a refused call checks in nothing", async () => {
    process.env.VERCEL_ENV = "production";
    expect((await call("Bearer not-the-secret")).status).toBe(401);
    expect(sentry.withMonitor).not.toHaveBeenCalled();
    expect(job).not.toHaveBeenCalled();
  });
});
