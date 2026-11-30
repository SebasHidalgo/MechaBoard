import { type NextRequest, NextResponse } from "next/server";
import { REMEMBERED, SHOP_COOKIE, safeNext } from "@/server/auth/rules";
import {
  currentUser,
  destinationAfterSignIn,
  shopCookie,
} from "@/server/auth/session";
import { membershipsOf } from "@/server/modules/shops/create";

// Where a signed-in person belongs, decided with the database (docs/tenancy.md, "Outside a shop context").
export async function GET(request: NextRequest) {
  // 303: followed with a GET by every browser. Relative: the browser stays on its own host.
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const user = await currentUser();
  if (!user) return to(`/entrar?next=${encodeURIComponent(next)}`);
  const remembered = request.cookies.get(SHOP_COOKIE)?.value;
  // One read of the memberships, for both: where the person goes, and the shop to remember.
  const memberships = membershipsOf(user.id);
  const path = await destinationAfterSignIn(
    user,
    next,
    remembered,
    memberships,
  );
  const mine = await memberships;
  if (mine.length !== 1 || remembered === mine[0].shopId) return to(path);
  // Only an /app page is checked by the proxy, so only it carries the mark.
  const url = new URL(path, request.nextUrl);
  if (/^\/app(\/|$)/.test(url.pathname)) url.searchParams.set(REMEMBERED, "1");
  const response = to(`${url.pathname}${url.search}`);
  response.cookies.set(
    SHOP_COOKIE,
    mine[0].shopId,
    shopCookie(request.headers),
  );
  return response;
}
