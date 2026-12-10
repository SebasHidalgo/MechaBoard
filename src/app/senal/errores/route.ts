import type { NextRequest } from "next/server";
import { sentryEnvironment } from "@/lib/monitoring";
import { logStep } from "@/server/log";

// The browser's error reports reach Sentry from here, as the envelope alone (docs/deploy.md §2.10).
const MAX_BYTES = 200_000;
const KEPT_ANSWER = ["content-type", "retry-after", "x-sentry-rate-limits"];

// The project's own ingest, from its DSN: https://<key>@<host>/<project>.
function ingest(dsn: string) {
  const url = new URL(dsn);
  const project = url.pathname.split("/").filter(Boolean).at(-1);
  return `${url.protocol}//${url.host}/api/${project}/envelope/?sentry_key=${url.username}&sentry_version=7`;
}

export async function POST(request: NextRequest) {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn || !sentryEnvironment(dsn, process.env.VERCEL_ENV))
    return new Response(null, { status: 404 });
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return new Response(null, { status: 413 });
  const head = new TextDecoder().decode(body).split("\n", 1)[0];
  let named: unknown;
  try {
    named = (JSON.parse(head) as { dsn?: unknown }).dsn;
  } catch {
    return new Response(null, { status: 400 });
  }
  if (named !== dsn) return new Response(null, { status: 403 });
  try {
    const answer = await fetch(ingest(dsn), {
      method: "POST",
      headers: { "content-type": "application/x-sentry-envelope" },
      body,
      cache: "no-store",
    });
    const headers = new Headers({ "cache-control": "no-store" });
    for (const name of KEPT_ANSWER) {
      const value = answer.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(answer.body, { status: answer.status, headers });
  } catch {
    logStep("monitoring.relay_failed");
    return new Response(null, { status: 502 });
  }
}
