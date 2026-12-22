import { connection, type NextRequest } from "next/server";
import { clientIp } from "@/server/ip";
import { SESSION_COOKIE } from "@/server/modules/receptions/link-access";
import { receiptPhoto } from "@/server/modules/receptions/links";

// A full photo through a customer's link (R10, F2-J), within its session after the code (F2-J4): a link of one minute, only when opened; any miss the same 404.

const HEADERS = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
};

export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/r/[token]/fotos/[photo]">,
) {
  await connection();
  const { token, photo } = await params;
  const link = await receiptPhoto(
    token,
    clientIp(request.headers),
    photo,
    request.cookies.get(SESSION_COOKIE)?.value,
  );
  if (link === "limit")
    return new Response(null, { status: 429, headers: HEADERS });
  if (!link) return new Response(null, { status: 404, headers: HEADERS });
  return new Response(null, {
    status: 302,
    headers: { ...HEADERS, location: link },
  });
}
