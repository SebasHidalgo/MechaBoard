import type { CaptureResult, PostHogConfig } from "posthog-js";
import { scrub } from "./scrub";

// PostHog, in production only, without cookies or storage (docs/deploy.md §2.11).

// The app's own path the browser sends events to; src/app/senal relays them.
const ANALYTICS_PATH = "/senal";
// US region; the EU's are eu.i.posthog.com and eu.posthog.com.
export const POSTHOG_HOST = "https://us.i.posthog.com";
const POSTHOG_UI = "https://us.posthog.com";

/** On in production with a key; the e2e build turns it on too, and its relay sends nothing out. */
export function analyticsOn(
  key: string | undefined,
  env: string | undefined,
  test?: string,
) {
  return Boolean(key) && (env === "production" || test === "1");
}

/** The browser asks not to be followed: Do Not Track or Global Privacy Control. */
export function trackingRefused(browser: {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
}) {
  return (
    browser.doNotTrack === "1" ||
    browser.doNotTrack === "yes" ||
    browser.globalPrivacyControl === true
  );
}

// PostHog reads these as they are: the project's public key, the visitor's id, the browser's name.
const KEPT = new Set(["token", "distinct_id", "$raw_user_agent"]);
const ADDRESS = /^(https?:\/\/|\/)/;
// Where a visitor came from, as its site only: a page on another site can name its owner.
const REFERRER = /referrer$/;
const site = (value: string) => {
  try {
    return new URL(value).origin;
  } catch {
    return scrub(value);
  }
};

const clean = (value: unknown, depth = 0): unknown => {
  if (typeof value === "string")
    return scrub(ADDRESS.test(value) ? value.split(/[?#]/)[0] : value);
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => clean(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      KEPT.has(k)
        ? v
        : REFERRER.test(k) && typeof v === "string"
          ? site(v)
          : clean(v, depth + 1),
    ]),
  );
};

/** What an event may carry: addresses without their query, every text scrubbed, no IP or location. */
function scrubCapture(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  const properties = clean(event.properties) as Record<string, unknown>;
  delete properties.$ip;
  return {
    ...event,
    properties: { ...properties, $geoip_disable: true },
    ...(event.$set && { $set: clean(event.$set) as CaptureResult["$set"] }),
    ...(event.$set_once && {
      $set_once: clean(event.$set_once) as CaptureResult["$set_once"],
    }),
  };
}

/** Page views and nothing else from the browser: no recording, surveys, clicks, typing or flags. */
export const POSTHOG_OPTIONS: Partial<PostHogConfig> = {
  api_host: ANALYTICS_PATH,
  ui_host: POSTHOG_UI,
  persistence: "memory",
  respect_dnt: true,
  person_profiles: "identified_only",
  capture_pageview: "history_change",
  capture_pageleave: false,
  autocapture: false,
  rageclick: false,
  capture_dead_clicks: false,
  capture_heatmaps: false,
  capture_exceptions: false,
  capture_performance: false,
  disable_session_recording: true,
  disable_surveys: true,
  disable_product_tours: true,
  disable_conversations: true,
  disable_web_experiments: true,
  disable_external_dependency_loading: true,
  advanced_disable_flags: true,
  save_campaign_params: false,
  mask_all_text: true,
  mask_all_element_attributes: true,
  before_send: scrubCapture,
  // Next answers "/senal/e/" with a redirect, and the browser would post each batch again.
  rewriteRequestPath: (url) => {
    url.pathname = url.pathname.replace(/\/$/, "");
    return url;
  },
};
