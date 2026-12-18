import { after, connection, type NextRequest } from "next/server";
import {
  PHOTO_BYTES_MAX,
  PHOTO_SIDE,
  type PhotoProblem,
  THUMB_BYTES_MAX,
  THUMB_SIDE,
} from "@/lib/photos";
import { shopSession } from "@/server/auth/session";
import { logUnexpected } from "@/server/log";
import {
  drainPhotoDeletions,
  photoInput,
  photoPlace,
  recordPhoto,
} from "@/server/modules/receptions/photos";
import { cleanJpeg } from "@/server/photos/jpeg";
import {
  removeFiles,
  removesFiles,
  signedLinks,
  storePhoto,
  THUMB_SECONDS,
} from "@/server/photos/storage";

// A photo's one way in (docs/f2.md, R9, F2-I): sent alone from the phone, shrunk and without location, under Vercel's 4.5 MB; the server's time counts.

const refused = (status: number, problem: PhotoProblem) =>
  Response.json(
    { ok: false, problem },
    { status, headers: { "cache-control": "no-store" } },
  );
// Files Storage took for a photo that was then refused: deleted at once where the server holds the key.
const forget = (paths: string[]) => async () => {
  if (!removesFiles()) return;
  await removeFiles(paths).catch((e: unknown) =>
    logUnexpected("photo.forget_failed", e, { files: paths.length }),
  );
};

export async function POST(request: NextRequest) {
  await connection();
  // Only the app's own pages send it: a page elsewhere carries another origin.
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || URL.parse(origin)?.host !== host)
    return refused(403, "sesion");
  const s = await shopSession();
  if (!s.ok) return refused(401, "sesion");
  const ctx = s.session.ctx;
  const form = await request.formData().catch(() => null);
  if (!form) return refused(400, "archivo");
  if (String(form.get("shopId") ?? "") !== ctx.shopId)
    return refused(409, "taller");
  const input = photoInput({
    receptionId: form.get("receptionId"),
    slot: form.get("slot"),
    zone: form.get("zone"),
    caption: form.get("caption"),
    unmark: form.get("unmark"),
  });
  const photo = form.get("photo");
  const thumb = form.get("thumb");
  if (!input || !(photo instanceof File) || !(thumb instanceof File))
    return refused(400, "archivo");
  if (photo.size > PHOTO_BYTES_MAX || thumb.size > THUMB_BYTES_MAX)
    return refused(413, "tamano");
  const full = cleanJpeg(new Uint8Array(await photo.arrayBuffer()));
  const small = cleanJpeg(new Uint8Array(await thumb.arrayBuffer()));
  if (
    !full ||
    !small ||
    Math.max(full.width, full.height) > PHOTO_SIDE ||
    Math.max(small.width, small.height) > THUMB_SIDE
  )
    return refused(422, "archivo");
  const place = await photoPlace(ctx, input, form.get("id"));
  if (!place.ok) return refused(409, place.problem);
  if (place.recorded) return sent(place, input);
  const files = [place.path, place.thumbPath];
  const stored = await storePhoto([
    { path: place.path, bytes: full.bytes },
    { path: place.thumbPath, bytes: small.bytes },
  ]);
  if (!stored) {
    after(forget(files));
    return refused(502, "red");
  }
  const recorded = await recordPhoto(ctx, {
    ...input,
    id: place.id,
    path: place.path,
    thumbPath: place.thumbPath,
    bytes: full.bytes.length,
    width: full.width,
    height: full.height,
  }).catch((e: unknown) => {
    after(forget(files));
    throw e;
  });
  if (!recorded.ok) {
    after(forget(files));
    return refused(409, recorded.problem);
  }
  // A send repeated meanwhile recorded first: its files stand, and this one's go.
  if (recorded.thumbPath !== place.thumbPath) {
    after(forget(files));
    return sent({ id: place.id, thumbPath: recorded.thumbPath }, input);
  }
  // The photo it took the place of waits in the queue: its files go now.
  if (recorded.replaced && removesFiles())
    after(() =>
      drainPhotoDeletions().catch((e: unknown) =>
        logUnexpected("photo.drain_failed", e),
      ),
    );
  return sent(place, input);

  async function sent(
    p: { id: string; thumbPath: string },
    i: { slot: string; zone: string | null; caption: string | null },
  ) {
    const links = await signedLinks([p.thumbPath], THUMB_SECONDS, ctx);
    return Response.json(
      {
        ok: true,
        photo: {
          id: p.id,
          slot: i.slot,
          zone: i.zone,
          caption: i.caption,
          thumbUrl: links.get(p.thumbPath) ?? null,
        },
      },
      { headers: { "cache-control": "no-store" } },
    );
  }
}
