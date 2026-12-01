"use client";

import * as Sentry from "@sentry/nextjs";
import type { PostHog } from "posthog-js";
import { useEffect, useLayoutEffect } from "react";
import {
  browserAnalytics,
  forgetPerson,
  startedAnalytics,
} from "@/lib/analytics-browser";

// Who is acting, by id only, for Sentry's reports and PostHog's page views (docs/deploy.md §11, §12).
export function Identity({
  profileId,
  shopId,
}: {
  profileId: string;
  shopId: string;
}) {
  // A layout effect: inside the commit, before the microtask that captures this page's view.
  useLayoutEffect(() => {
    Sentry.setUser({ id: profileId });
    Sentry.setTag("shop", shopId);
    // Started before (signed in on this page, or another shop without a reload): only a real change sends.
    const claim = (posthog: PostHog) => {
      if (posthog.get_distinct_id() !== profileId) posthog.identify(profileId);
      if (posthog.getGroups().shop !== shopId) posthog.group("shop", shopId);
    };
    let left = false;
    const running = startedAnalytics();
    if (running) claim(running);
    // On a full load PostHog starts here, as this person and shop: nothing more to send.
    else
      void browserAnalytics({ profileId, shopId }).then((posthog) => {
        if (posthog && !left) claim(posthog);
      });
    return () => {
      left = true;
      Sentry.setUser(null);
      Sentry.setTag("shop", undefined);
      // Leaving the shop's pages (signing out, too) forgets the person before the next page view.
      forgetPerson();
    };
  }, [profileId, shopId]);
  return null;
}

/** The shop's pages showing a notice instead (no shop yet, or none chosen): PostHog starts as nobody. */
export function AnonymousAnalytics() {
  useEffect(() => {
    void browserAnalytics();
  }, []);
  return null;
}
