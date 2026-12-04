import { type NextRequest, NextResponse } from "next/server";
import { flashOf } from "@/lib/flash";
import {
  ADMIN_COOKIE,
  REMEMBERED,
  SHOP_COOKIE,
  safeNext,
} from "@/server/auth/rules";
import {
  currentUser,
  destinationAfterSignIn,
  markAdmin,
  shopCookie,
} from "@/server/auth/session";
import { membershipsOf } from "@/server/modules/shops/create";
import { SHOP_PAGES } from "@/shared/paths";

// Where a signed-in person belongs, decided with the database (docs/tenancy.md, "Outside a shop context").
export async function GET(request: NextRequest) {
  // 303: followed with a GET by every browser. Relative: the browser stays on its own host.
  const to = (url: URL) =>
    new NextResponse(null, {
      status: 303,
      headers: { Location: `${url.pathname}${url.search}` },
    });
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const user = await currentUser();
  if (!user)
    return to(
      new URL(`/entrar?next=${encodeURIComponent(next)}`, request.nextUrl),
    );
  const remembered = request.cookies.get(SHOP_COOKIE)?.value;
  // One read of the memberships, for both: where the person goes, and the shop to remember.
  const memberships = membershipsOf(user.id);
  const url = new URL(
    await destinationAfterSignIn(user, next, remembered, memberships),
    request.nextUrl,
  );
  const mine = await memberships;
  const remember = mine.length === 1 && remembered !== mine[0].shopId;
  // Only an /app page is checked by the proxy, so only it carries the mark.
  if (remember && SHOP_PAGES.test(url.pathname))
    url.searchParams.set(REMEMBERED, "1");
  // A known answer from the way here (a refused sign-out) shows where the person lands.
  const aviso = request.nextUrl.searchParams.get("aviso");
  if (flashOf(aviso)) url.searchParams.set("aviso", aviso!);
  const response = to(url);
  markAdmin(
    response.cookies,
    request.headers,
    user,
    url.pathname,
    request.cookies.has(ADMIN_COOKIE),
  );
  if (remember)
    response.cookies.set(
      SHOP_COOKIE,
      mine[0].shopId,
      shopCookie(request.headers),
    );
  return response;
}
