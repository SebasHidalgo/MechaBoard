import { createHash, timingSafeEqual } from "node:crypto";
import { type NextRequest, connection } from "next/server";
import { logStep } from "@/server/log";
import { deleteExpiredPilotRequests } from "@/server/modules/pilot/retention";

// Vercel Cron calls this daily (vercel.json), signed with CRON_SECRET; the job knows nothing of its caller.
const digest = (text: string) => createHash("sha256").update(text).digest();
function signed(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${secret}`),
  );
}

export async function GET(request: NextRequest) {
  // At request time only: a build never runs it, nor keeps an answer.
  await connection();
  if (!signed(request)) {
    logStep("job.refused", { path: "/cron/retencion" });
    return new Response(null, { status: 401 });
  }
  return Response.json({
    deleted: await deleteExpiredPilotRequests(new Date()),
  });
}
