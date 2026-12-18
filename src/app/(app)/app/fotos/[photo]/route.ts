import { connection, type NextRequest } from "next/server";
import { shopSession } from "@/server/auth/session";
import { photoFile } from "@/server/modules/receptions/photos";
import { PHOTO_SECONDS, signedLinks } from "@/server/photos/storage";

// A full photo, only when opened (docs/f2.md, R9): a link of one minute to a file the person's role may see.

const NONE = { status: 404, headers: { "cache-control": "no-store" } };

export async function GET(
  _request: NextRequest,
  { params }: RouteContext<"/app/fotos/[photo]">,
) {
  await connection();
  const s = await shopSession();
  if (!s.ok) return new Response(null, NONE);
  const path = await photoFile(s.session.ctx, (await params).photo);
  if (!path) return new Response(null, NONE);
  const link = (await signedLinks([path], PHOTO_SECONDS, s.session.ctx)).get(
    path,
  );
  if (!link) return new Response(null, NONE);
  return new Response(null, {
    status: 302,
    headers: { location: link, "cache-control": "private, no-store" },
  });
}
