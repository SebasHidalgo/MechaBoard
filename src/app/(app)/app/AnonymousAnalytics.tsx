"use client";

import { useEffect } from "react";
import { browserAnalytics } from "@/lib/analytics-browser";

/** The shop's pages showing a notice instead (no shop yet, or none chosen): PostHog starts as nobody. */
export function AnonymousAnalytics() {
  useEffect(() => {
    void browserAnalytics();
  }, []);
  return null;
}
