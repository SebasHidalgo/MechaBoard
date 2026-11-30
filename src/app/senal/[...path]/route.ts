import type { NextRequest } from "next/server";
import { POSTHOG_HOST, analyticsOn } from "@/lib/analytics";
import { logStep } from "@/server/log";

// The browser's events reach PostHog from here, without the person's cookies or address (docs/deploy.md §12).
const RELAYED = new Set(["e"]);
const KEPT_HEADERS = ["content-type", "content-encoding"];

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/senal/[...path]">,
) {
  const path = (await ctx.params).path.join("/");
  const test = process.env.NEXT_PUBLIC_ANALYTICS_TEST;
  if (
    !RELAYED.has(path) ||
    !analyticsOn(
      process.env.NEXT_PUBLIC_POSTHOG_KEY,
      process.env.VERCEL_ENV,
      test,
    )
  )
    return new Response(null, { status: 404 });
  const body = await request.arrayBuffer();
  // The e2e build: nothing leaves this machine.
  if (test === "1") return Response.json({ status: 1 });
  const headers = new Headers();
  for (const name of KEPT_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const answer = await fetch(
      `${POSTHOG_HOST}/${path}/${request.nextUrl.search}`,
      { method: "POST", headers, body, cache: "no-store" },
    );
    return new Response(answer.body, {
      status: answer.status,
      headers: {
        "content-type": answer.headers.get("content-type") ?? "text/plain",
        "cache-control": "no-store",
      },
    });
  } catch {
    logStep("analytics.relay_failed");
    return new Response(null, { status: 502 });
  }
}
