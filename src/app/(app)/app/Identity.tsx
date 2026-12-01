"use client";

import * as Sentry from "@sentry/nextjs";
import { useLayoutEffect } from "react";
import { browserAnalytics, forgetPerson } from "@/lib/analytics-browser";

// Who is acting, by id only, for Sentry's reports and PostHog's page views (docs/deploy.md §11, §12).
export function Identity({
  profileId,
  shopId,
}: {
  profileId: string;
  shopId: string;
}) {
  // A layout effect: leaving (signing out) forgets the person inside the commit, before PostHog's next page view.
  useLayoutEffect(() => {
    Sentry.setUser({ id: profileId });
    Sentry.setTag("shop", shopId);
    let left = false;
    // On a full load PostHog starts here, as this person and shop: nothing more to send.
    void browserAnalytics({ profileId, shopId }).then((posthog) => {
      if (!posthog || left) return;
      // Started before (signed in on this page, or another shop without a reload): only a real change sends.
      if (posthog.get_distinct_id() !== profileId) posthog.identify(profileId);
      if (posthog.getGroups().shop !== shopId) posthog.group("shop", shopId);
    });
    return () => {
      left = true;
      Sentry.setUser(null);
      Sentry.setTag("shop", undefined);
      forgetPerson();
    };
  }, [profileId, shopId]);
  return null;
}
