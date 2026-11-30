"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

// Who is acting, by id only, for a report from this browser (docs/deploy.md §11).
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
    return () => {
      Sentry.setUser(null);
      Sentry.setTag("shop", undefined);
    };
  }, [profileId, shopId]);
  return null;
}
