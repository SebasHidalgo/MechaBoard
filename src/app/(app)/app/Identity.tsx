"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { browserAnalytics } from "@/lib/analytics-browser";

// Who is acting, by id only, for Sentry's reports and PostHog's page views (docs/deploy.md §11, §12).
export function Identity({
  profileId,
  shopId,
}: {
  profileId: string;
  shopId: string;
}) {
  useEffect(() => {
    Sentry.setUser({ id: profileId });
    Sentry.setTag("shop", shopId);
    let left = false;
    void browserAnalytics().then((posthog) => {
      if (!posthog || left) return;
      posthog.identify(profileId);
      posthog.group("shop", shopId);
    });
    return () => {
      left = true;
      Sentry.setUser(null);
      Sentry.setTag("shop", undefined);
      void browserAnalytics().then((posthog) => posthog?.reset());
    };
  }, [profileId, shopId]);
  return null;
}
