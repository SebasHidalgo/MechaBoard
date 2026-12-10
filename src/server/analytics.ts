import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { PostHog } from "posthog-node";
import { POSTHOG_HOST, analyticsOn } from "@/lib/analytics";
import { logStep } from "@/server/log";

// The moments worth counting, sent by the server (docs/deploy.md §2.11); never a name, email or phone.
type ProductEvent =
  | "sign_in_completed"
  | "shop_created"
  | "invitation_sent"
  | "invitation_accepted"
  | "pilot_form_sent";

let client: PostHog | null | undefined;

function create() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key || !analyticsOn(key, process.env.VERCEL_ENV)) return null;
  return new PostHog(key, {
    host: POSTHOG_HOST,
    flushAt: 1,
    flushInterval: 0,
    fetchRetryCount: 0,
    disableGeoip: true,
    enableExceptionAutocapture: false,
  });
}

/** One event after the response, by ids only; nothing when the browser asks not to be followed. */
export async function track(
  event: ProductEvent,
  who: { profileId?: string; shopId?: string } = {},
  properties: Record<string, string> = {},
) {
  client ??= create();
  const posthog = client;
  if (!posthog) return;
  const asked = await headers();
  if (asked.get("dnt") === "1" || asked.get("sec-gpc") === "1") return;
  after(async () => {
    try {
      await posthog.captureImmediate({
        event,
        properties,
        ...(who.profileId
          ? { distinctId: who.profileId }
          : { options: { process_person_profile: false } }),
        ...(who.shopId && { groups: { shop: who.shopId } }),
      });
    } catch {
      logStep("analytics.failed", { event });
    }
  });
}
