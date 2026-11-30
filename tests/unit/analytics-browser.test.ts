import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";
import { POSTHOG_OPTIONS, analyticsOn, trackingRefused } from "@/lib/analytics";

// The browser's PostHog: page views only, nothing kept in the browser, nothing personal sent.
const TOKEN = "Kx3pQ9vLm2Rt7Ws4Yz8Bn1Cd6Fg0Hj5KaLb2Mc3Nd4";
const KEY = "phc_ProjectKey0000000000000000000000000000000";
const PERSON = "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70";

const pageview = (): CaptureResult => ({
  uuid: "01a22e45-12d7-72bb-a536-730864d08bfb",
  event: "$pageview",
  properties: {
    token: KEY,
    distinct_id: PERSON,
    $raw_user_agent: "Mozilla/5.0 Chrome/131.0.0.0",
    $current_url: `https://www.mechaboard.com/invitacion/${TOKEN}?correo=ana.perez@example.com#x`,
    $pathname: `/invitacion/${TOKEN}`,
    $referrer: "https://mail.example.com/?to=8123-4567",
    $title: "Código 482913 para ana.perez@example.com",
    $ip: "190.10.20.30",
  },
  $set_once: {
    $initial_current_url:
      "https://www.mechaboard.com/entrar?correo=ana.perez@example.com",
  },
});

describe("what the browser sends to PostHog", () => {
  const sent = POSTHOG_OPTIONS.before_send as (
    e: CaptureResult | null,
  ) => CaptureResult | null;

  it("addresses lose their query and tokens, texts their personal data, and there is no IP or location", () => {
    const out = sent(pageview())!;
    const text = JSON.stringify(out);
    for (const personal of [
      "ana.perez@example.com",
      "8123-4567",
      "482913",
      TOKEN.slice(0, 20),
      "190.10.20.30",
      "correo=",
      "#x",
    ])
      expect(text).not.toContain(personal);
    expect(out.properties.$current_url).toBe(
      "https://www.mechaboard.com/invitacion/<token>",
    );
    expect(out.properties.$geoip_disable).toBe(true);
    expect(out.properties).not.toHaveProperty("$ip");
  });

  it("says only which site a visitor came from, never the page: a profile's address names its owner", () => {
    const out = sent({
      ...pageview(),
      properties: {
        ...pageview().properties,
        $referrer: "https://www.facebook.com/ana.quesada.75/",
        $session_entry_referrer: "https://l.facebook.com/l.php?u=x",
      },
      $set_once: {
        $initial_referrer: "https://www.facebook.com/ana.quesada.75/",
        $initial_referring_domain: "www.facebook.com",
      },
    })!;
    expect(JSON.stringify(out)).not.toContain("ana.quesada");
    expect(out.properties.$referrer).toBe("https://www.facebook.com");
    expect(out.properties.$session_entry_referrer).toBe(
      "https://l.facebook.com",
    );
    expect(out.$set_once).toEqual({
      $initial_referrer: "https://www.facebook.com",
      $initial_referring_domain: "www.facebook.com",
    });
    expect(
      sent({
        ...pageview(),
        properties: { ...pageview().properties, $referrer: "$direct" },
      })!.properties.$referrer,
    ).toBe("$direct");
  });

  it("keeps what PostHog needs to take the event: its key and the visitor's id", () => {
    const out = sent(pageview())!;
    expect(out.properties.token).toBe(KEY);
    expect(out.properties.distinct_id).toBe(PERSON);
  });

  it("keeps nothing in the browser and records nothing but page views", () => {
    expect(POSTHOG_OPTIONS).toMatchObject({
      api_host: "/senal",
      persistence: "memory",
      respect_dnt: true,
      capture_pageview: "history_change",
      capture_pageleave: false,
      autocapture: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      capture_exceptions: false,
      capture_performance: false,
    });
  });
});

describe("when PostHog runs", () => {
  it.each([
    ["phc_x", "production", undefined, true],
    ["phc_x", "preview", undefined, false],
    ["phc_x", undefined, undefined, false],
    ["", "production", undefined, false],
    [undefined, "production", undefined, false],
    ["phc_x", undefined, "1", true],
  ])("key %j on %j (test %j): %s", (key, env, test, on) => {
    expect(analyticsOn(key, env, test)).toBe(on);
  });

  it.each([
    [{ doNotTrack: "1" }, true],
    [{ doNotTrack: "yes" }, true],
    [{ globalPrivacyControl: true }, true],
    [{ doNotTrack: "0", globalPrivacyControl: false }, false],
    [{ doNotTrack: null }, false],
  ])("%j refuses tracking: %s", (browser, refused) => {
    expect(trackingRefused(browser)).toBe(refused);
  });
});
