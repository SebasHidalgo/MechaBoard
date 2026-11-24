import { type NextRequest, NextResponse } from "next/server";
import { devRoutesEnabled, isDevRoute } from "@/lib/dev-routes";

// Request-time gate: dev pages answer 404 unless the flag is on outside production.
export function proxy(request: NextRequest) {
  if (isDevRoute(request.nextUrl.pathname) && !devRoutesEnabled()) {
    return NextResponse.rewrite(new URL("/_dev-route-off", request.url), {
      status: 404,
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dev", "/dev/:path*", "/design", "/design/:path*"],
};
