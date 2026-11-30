import type { PostHog } from "posthog-js";
import { POSTHOG_OPTIONS, analyticsOn, trackingRefused } from "./analytics";

// Loaded only when it runs: off, the browser downloads none of PostHog.
let ready: Promise<PostHog | null> | undefined;

async function start() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (
    !key ||
    !analyticsOn(
      key,
      process.env.NEXT_PUBLIC_VERCEL_ENV,
      process.env.NEXT_PUBLIC_ANALYTICS_TEST,
    ) ||
    trackingRefused(navigator)
  )
    return null;
  const { default: posthog } = await import("posthog-js");
  posthog.init(key, POSTHOG_OPTIONS);
  return posthog;
}

/** The browser's PostHog once started; null without a key, off production, or when the browser refuses. */
export function browserAnalytics() {
  ready ??= start();
  return ready;
}
