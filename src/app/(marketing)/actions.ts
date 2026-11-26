"use server";

import { headers } from "next/headers";
import { hashIp, pilotDeps } from "@/server/modules/pilot/deps";
import type { PilotState } from "@/lib/pilot";
import { submitPilot } from "@/server/modules/pilot/submit";

export async function requestPilot(
  _prev: PilotState,
  formData: FormData,
): Promise<PilotState> {
  const h = await headers();
  // Vercel sets x-forwarded-for itself; the raw IP is hashed here and never kept.
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "unknown";
  let ipHash: string;
  try {
    ipHash = hashIp(ip);
  } catch (e) {
    console.error(
      JSON.stringify({
        event: "pilot.config",
        detail: e instanceof Error ? e.message : "unknown",
      }),
    );
    return { status: "error" };
  }
  return submitPilot(Object.fromEntries(formData), ipHash, pilotDeps(ipHash));
}
