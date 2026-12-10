import { gunzipSync } from "node:zlib";
import type { NextRequest } from "next/server";
import { POSTHOG_HOST, analyticsOn } from "@/lib/analytics";
import { logStep } from "@/server/log";

// The browser's events reach PostHog from here, without the person's cookies or address (docs/deploy.md §2.11).
const RELAYED = new Set(["e"]);
const KEPT_HEADERS = ["content-type", "content-encoding"];
const MAX_BYTES = 1_000_000;
const MAX_UNPACKED = 5_000_000;

// The batch's own project key, so the relay carries this project's events only.
function batchKey(body: ArrayBuffer): string | number {
  const bytes = new Uint8Array(body);
  let text: string;
  try {
    text =
      bytes[0] === 0x1f && bytes[1] === 0x8b
        ? gunzipSync(bytes, { maxOutputLength: MAX_UNPACKED }).toString("utf8")
        : new TextDecoder().decode(bytes);
  } catch (e) {
    return (e as { code?: unknown }).code === "ERR_BUFFER_TOO_LARGE"
      ? 413
      : 400;
  }
  try {
    const sent = JSON.parse(text) as { api_key?: unknown; token?: unknown };
    const key = sent.api_key ?? sent.token;
    return typeof key === "string" ? key : 400;
  } catch {
    return 400;
  }
}

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/senal/[...path]">,
) {
  const path = (await ctx.params).path.join("/");
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const test = process.env.NEXT_PUBLIC_ANALYTICS_TEST;
  if (!RELAYED.has(path) || !analyticsOn(key, process.env.VERCEL_ENV, test))
    return new Response(null, { status: 404 });
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return new Response(null, { status: 413 });
  const named = batchKey(body);
  if (typeof named === "number") return new Response(null, { status: named });
  if (named !== key) return new Response(null, { status: 403 });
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
