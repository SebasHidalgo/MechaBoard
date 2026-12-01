import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The daily call that runs the retention job: only Vercel Cron, which signs it with CRON_SECRET.
const job = vi.fn<(now: Date) => Promise<number>>(async () => 3);
vi.mock("@/server/modules/pilot/retention", () => ({
  deleteExpiredPilotRequests: (now: Date) => job(now),
}));
// Outside Next there is no request to wait for.
vi.mock("next/server", async (actual) => ({
  ...(await actual<typeof import("next/server")>()),
  connection: async () => {},
}));
const { GET } = await import("@/app/cron/retencion/route");

const SECRET = "s3cr3t-0123456789abcdef0123456789abcdef";
const saved = { ...process.env };
const call = (authorization?: string) =>
  GET(
    new NextRequest("https://www.mechaboard.com/cron/retencion", {
      headers: authorization ? { authorization } : {},
    }),
  );

beforeEach(() => {
  job.mockClear();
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
    expect(await answer.json()).toEqual({ deleted: 3 });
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

  it("is scheduled once a day, the most Vercel's Hobby plan runs", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons: { path: string; schedule: string }[];
    };
    expect(crons).toEqual([{ path: "/cron/retencion", schedule: "0 9 * * *" }]);
  });
});
