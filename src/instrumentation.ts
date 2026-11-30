import * as Sentry from "@sentry/nextjs";
import type { Instrumentation } from "next";
import { failureTags } from "./lib/monitoring";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs")
    (await import("./server/monitoring")).startSentry();
}

// Pages, routes and the proxy: the digest the error page shows goes on the event as a tag.
export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context,
) => {
  const digest =
    typeof err === "object" && err !== null && "digest" in err
      ? String(err.digest)
      : undefined;
  Sentry.withScope((scope) => {
    if (digest) scope.setTag("digest", digest);
    scope.setTags(failureTags(err));
    Sentry.captureRequestError(err, request, context);
  });
};
