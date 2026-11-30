import { sameOrigin } from "@/server/auth/rules";
import { logStep } from "@/server/log";

// An older page met an action this deploy dropped (src/lib/stale-action.ts); expected, so info.
export function POST(request: Request) {
  if (!sameOrigin(request.headers)) return new Response(null, { status: 403 });
  logStep("action.stale");
  return new Response(null, { status: 204 });
}
