import { createHash, timingSafeEqual } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { type NextRequest, connection } from "next/server";
import { logFailure, logStep } from "@/server/log";
import { RETENTION_MONITOR, checkedIn } from "@/server/monitoring";
import { deleteExpiredPilotRequests } from "@/server/modules/pilot/retention";

// Vercel Cron calls this daily (vercel.json), signed with CRON_SECRET; the job knows nothing of its caller.
const digest = (text: string) => createHash("sha256").update(text).digest();
const signed = (request: NextRequest, secret: string) =>
  timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${secret}`),
  );

// Vercel logs nothing for a cached or redirected answer: every answer is fresh (docs/deploy.md §13).
const FRESH = { "cache-control": "no-store" };

// Sentry hears of a missing secret once per server instance: calling the URL again adds a log line only.
let reported = false;

export async function GET(request: NextRequest) {
  // At request time only: a build never runs it, nor keeps an answer.
  await connection();
  const secret = process.env.CRON_SECRET;
  // Production without the secret deletes nothing, against /privacidad: a failure Sentry must hear of.
  if (!secret && process.env.VERCEL_ENV === "production") {
    const first = !reported;
    reported = true;
    logFailure(
      "job.unconfigured",
      { path: "/cron/retencion" },
      { report: first },
    );
    // A function may freeze once it answers: the event leaves first.
    if (first) await Sentry.flush(2000);
  }
  if (!secret || !signed(request, secret)) {
    if (secret) logStep("job.refused", { path: "/cron/retencion" });
    return new Response(null, { status: 401, headers: FRESH });
  }
  const deleted = await checkedIn(RETENTION_MONITOR, () =>
    deleteExpiredPilotRequests(new Date()),
  );
  return Response.json({ deleted }, { headers: FRESH });
}
