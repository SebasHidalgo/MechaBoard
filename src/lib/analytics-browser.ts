import type { PostHog } from "posthog-js";
import { POSTHOG_OPTIONS, analyticsOn, trackingRefused } from "./analytics";

/** The signed-in person and their shop, by id only, as the server's events name them. */
type Who = { profileId: string; shopId: string };

// Loaded only when it runs: off, the browser downloads none of PostHog.
let ready: Promise<PostHog | null> | undefined;
let started: PostHog | null = null;

async function start(who?: Who) {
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
  posthog.init(key, {
    ...POSTHOG_OPTIONS,
    ...(who && {
      // Known from the start, so no $identify; and the first page view (after `loaded`) carries the shop.
      bootstrap: { distinctID: who.profileId, isIdentifiedID: true },
      loaded: (ph) => ph.register({ $groups: { shop: who.shopId } }),
    }),
  });
  started = posthog;
  return posthog;
}

/** The browser's PostHog once started; null without a key, off production, or when the browser refuses. */
export function browserAnalytics(who?: Who) {
  ready ??= start(who);
  return ready;
}

/** The shop's pages start PostHog with the person (src/app/(app)/app/Identity.tsx); the rest at once. */
export const waitsForPerson = (path: string) => /^\/app(\/|$)/.test(path);

/** A customer's receipt (/r, F2-J) counts nothing: the customer is no user of the app. */
export const countsVisits = (path: string) => !/^\/r\//.test(path);

/** The started PostHog, at once (null before): a page view about to be captured can still be the person's. */
export const startedAnalytics = () => started;

/** Signing out: from now on nothing is the person's, nor tied to their device, on a shared shop computer too. */
export function forgetPerson() {
  if (started) started.reset(true);
  else void ready?.then((posthog) => posthog?.reset(true));
}
