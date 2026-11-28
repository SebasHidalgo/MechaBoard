import { sameOrigin } from "@/server/auth/rules";
import { logStep } from "@/server/log";

// A page from an older version met an action this deploy no longer knows (src/lib/stale-action.ts):
// an expected event of a deploy, logged at the info level. Only from this site's own pages.
export function POST(request: Request) {
  if (!sameOrigin(request.headers)) return new Response(null, { status: 403 });
  logStep("action.stale");
  return new Response(null, { status: 204 });
}
