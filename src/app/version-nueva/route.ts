import { logStep } from "@/server/log";

// A page from an older version met an action this deploy no longer knows (src/lib/stale-action.ts):
// an expected event of a deploy, logged at the info level. It carries nothing about the person.
export function POST() {
  logStep("action.stale");
  return new Response(null, { status: 204 });
}
