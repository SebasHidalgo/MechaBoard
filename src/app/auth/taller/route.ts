import { NextResponse } from "next/server";
import { sameOrigin } from "@/server/auth/rules";
import { SHOP_COOKIE, currentUser, shopCookie } from "@/server/auth/session";
import { membershipsOf } from "@/server/db/identity";

// Choosing the active shop: a plain POST that sets the cookie and answers 303, so the request for
// /app already carries it (a server action's redirect rendered /app without it). Only the person's
// own shops, only from a form on this site.
// Relative Location, and the origin compared with this request's own (as forwarded by a proxy):
// request.url can name another host (localhost in dev).
export async function POST(request: Request) {
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  if (!sameOrigin(request.headers)) return to("/elegir-taller");
  const user = await currentUser();
  if (!user) return to("/entrar?next=/elegir-taller");
  const shopId = String((await request.formData()).get("shopId") ?? "");
  const mine = await membershipsOf(user.id);
  if (!mine.some((m) => m.shopId === shopId)) return to("/elegir-taller");
  const response = to("/app");
  response.cookies.set(SHOP_COOKIE, shopId, shopCookie(request.headers));
  return response;
}
