import { type NextRequest, NextResponse } from "next/server";
import { SHOP_COOKIE, safeNext } from "@/server/auth/rules";
import {
  currentUser,
  destinationAfterSignIn,
  shopCookie,
} from "@/server/auth/session";
import { membershipsOf } from "@/server/modules/shops/create";

// Where a signed-in person belongs, with a real redirect (the proxy sends here what needs the
// database): the name step, a first shop, the chooser, or `next`. With exactly one shop it is
// remembered and the person goes on. Pages and actions still check the session themselves.
export async function GET(request: NextRequest) {
  // Relative Location: the browser stays on whatever host it used.
  const to = (path: string) =>
    new NextResponse(null, { status: 307, headers: { Location: path } });
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const user = await currentUser();
  if (!user) return to(`/entrar?next=${encodeURIComponent(next)}`);
  const remembered = request.cookies.get(SHOP_COOKIE)?.value;
  const response = to(await destinationAfterSignIn(user, next, remembered));
  const mine = await membershipsOf(user.id);
  if (mine.length === 1 && remembered !== mine[0].shopId)
    response.cookies.set(
      SHOP_COOKIE,
      mine[0].shopId,
      shopCookie(request.headers),
    );
  return response;
}
