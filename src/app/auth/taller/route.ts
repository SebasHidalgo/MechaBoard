import { NextResponse } from "next/server";
import { requestOrigin, sameOrigin } from "@/server/auth/rules";
import { SHOP_COOKIE, currentUser, shopCookie } from "@/server/auth/session";
import { membershipsOf } from "@/server/modules/shops/create";
import { logStep } from "@/server/log";

// Choosing the active shop: a plain POST that sets the cookie and answers 303, so the request for
// /app already carries it (a server action's redirect rendered /app without it). Only the person's
// own shops, only from a form on this site. Relative Location, and the origin compared with this
// request's own as forwarded by a proxy: request.url can name another host (localhost in dev).
export async function POST(request: Request) {
  const h = request.headers;
  const own = requestOrigin(h);
  const origin = h.get("origin");
  logStep("shop_choice.received", {
    host: own?.host,
    https: own?.protocol === "https:",
    // A malformed Origin is logged as such and refused below, never thrown.
    origin: !origin
      ? "none"
      : origin === "null"
        ? "null"
        : URL.canParse(origin)
          ? new URL(origin).host
          : "invalid",
  });
  const refuse = (reason: string, path: string) => {
    logStep("shop_choice.refused", { reason });
    return to(path);
  };
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  if (!sameOrigin(h)) return refuse("cross_site", "/elegir-taller");
  const user = await currentUser();
  if (!user) return refuse("signed_out", "/entrar?next=/elegir-taller");
  const shopId = String((await request.formData()).get("shopId") ?? "");
  const mine = await membershipsOf(user.id);
  if (!mine.some((m) => m.shopId === shopId))
    return refuse("not_a_member", "/elegir-taller");
  const options = shopCookie(h);
  const response = to("/app");
  response.cookies.set(SHOP_COOKIE, shopId, options);
  logStep("shop_choice.accepted", {
    shops: mine.length,
    cookie_secure: options.secure,
    cookie_same_site: options.sameSite,
    cookie_http_only: options.httpOnly,
    cookie_max_age_days: options.maxAge / 86400,
  });
  return response;
}
