import { createHash, timingSafeEqual } from "node:crypto";
import { type NextRequest, connection } from "next/server";
import { logFailure, logStep } from "@/server/log";
import { deleteExpiredPilotRequests } from "@/server/modules/pilot/retention";

// Vercel Cron calls this daily (vercel.json), signed with CRON_SECRET; the job knows nothing of its caller.
const digest = (text: string) => createHash("sha256").update(text).digest();
const signed = (request: NextRequest, secret: string) =>
  timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${secret}`),
  );

export async function GET(request: NextRequest) {
  // At request time only: a build never runs it, nor keeps an answer.
  await connection();
  const secret = process.env.CRON_SECRET;
  // Production without the secret deletes nothing, against /privacidad: a failure, so Sentry says so.
  if (!secret && process.env.VERCEL_ENV === "production")
    logFailure("job.unconfigured", { path: "/cron/retencion" });
  if (!secret || !signed(request, secret)) {
    if (secret) logStep("job.refused", { path: "/cron/retencion" });
    return new Response(null, { status: 401 });
  }
  return Response.json({
    deleted: await deleteExpiredPilotRequests(new Date()),
  });
}
