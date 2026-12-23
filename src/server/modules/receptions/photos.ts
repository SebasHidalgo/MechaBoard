import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import {
  CAPTION_MAX,
  EXTRA_PHOTOS_MAX,
  inStepOrder,
  isGuided,
  type PhotoProblem,
  type PhotoSlot,
  type ShownPhoto,
} from "@/lib/photos";
import {
  CorrectionClosedError,
  CustomerErasedError,
  inBatches,
  JOB_BATCH,
  PhotoError,
  type ShopContext,
  withJob,
  withShop,
} from "@/server/db";
import { dbFacts } from "@/server/db/errors";
import { logStep } from "@/server/log";
import {
  dropFiles,
  removeFiles,
  removesFiles,
  signedLinks,
  THUMB_SECONDS,
} from "@/server/photos/storage";
import { can, type Role } from "@/shared/permissions";
import { holdReception, mayCorrect } from "./receptions";

// Step 7's photos (docs/f2.md, R9, F2-I): checked before the files travel, recorded once Storage has them; the database holds every rule again.

const uuid = z.uuid();
const SLOTS = [
  "front",
  "back",
  "left",
  "right",
  "dashboard",
  "damage",
  "extra",
];

type PhotoInput = {
  receptionId: string;
  slot: PhotoSlot;
  zone: string | null;
  caption: string | null;
  // «No se pudieron tomar fotos» unticked on the page: the photo takes the saved reason's place.
  unmark: boolean;
};
type Answer<T> = ({ ok: true } & T) | { ok: false; problem: PhotoProblem };

/** What a photo's fields ask for, as sent; null when they ask for nothing a reception has. */
export function photoInput(form: {
  receptionId?: unknown;
  slot?: unknown;
  zone?: unknown;
  caption?: unknown;
  unmark?: unknown;
}): PhotoInput | null {
  const id = String(form.receptionId ?? "");
  const slot = String(form.slot ?? "");
  if (!uuid.safeParse(id).success || !SLOTS.includes(slot)) return null;
  const zone = slot === "damage" ? String(form.zone ?? "").trim() : "";
  const caption = slot === "extra" ? String(form.caption ?? "").trim() : "";
  if (slot === "damage" && !/^[a-z_]{1,40}$/.test(zone)) return null;
  if ([...caption].length > CAPTION_MAX) return null;
  return {
    receptionId: id,
    slot: slot as PhotoSlot,
    zone: zone || null,
    caption: caption || null,
    unmark: form.unmark === "1",
  };
}

// Where a photo may go now, by the reception's state and the person's role (R12); the same words the database's refusals get.
async function placeFor(
  db: Prisma.TransactionClient,
  role: Role,
  input: PhotoInput,
): Promise<PhotoProblem | null> {
  // Who receives takes and corrects photos; a mechanic never does (R12), and sees no draft to ask about.
  if (!can(role, { action: "receiveVehicles" })) return "cerrada";
  const r = await db.reception.findFirst({
    where: { id: input.receptionId },
    select: {
      status: true,
      receivedAt: true,
      damages: true,
      photosNoneReason: true,
      customer: { select: { erasedAt: true } },
    },
  });
  if (!r) return "no-esta";
  if (r.customer.erasedAt) return "borrado";
  if (r.status === "draft") {
    if (r.photosNoneReason && !input.unmark) return "ninguna";
  } else {
    if (
      r.status !== "received" ||
      !r.receivedAt ||
      !mayCorrect(role, r.receivedAt, new Date())
    )
      return "cerrada";
    // A correction only adds (R9): a slot's or a damage's photo is from step 7's page, left open after receiving.
    if (input.slot !== "extra") return "recibida";
  }
  const marked = Array.isArray(r.damages) ? r.damages : [];
  if (
    input.slot === "damage" &&
    !marked.some((m) => (m as { zone?: unknown } | null)?.zone === input.zone)
  )
    return "zona";
  if (input.slot === "extra") {
    // Every extra photo says what it shows (F2-I2).
    if (!input.caption) return "leyenda";
    const extras = await db.receptionPhoto.count({
      where: { receptionId: input.receptionId, slot: "extra" },
    });
    if (extras >= EXTRA_PHOTOS_MAX) return "llena";
  }
  return null;
}

// The photo the phone's id already names: this person's on this reception, or an id that is not theirs to send.
async function recordedAs(
  db: Prisma.TransactionClient,
  ctx: ShopContext,
  id: string,
  receptionId: string,
): Promise<Answer<{ path: string; thumbPath: string }> | null> {
  const p = await db.receptionPhoto.findFirst({
    where: { id },
    select: {
      receptionId: true,
      createdBy: true,
      path: true,
      thumbPath: true,
    },
  });
  if (!p) return null;
  return p.receptionId === receptionId && p.createdBy === ctx.profileId
    ? { ok: true, path: p.path, thumbPath: p.thumbPath }
    : { ok: false, problem: "archivo" };
}

/** Before the files travel to Storage: where they go, named apart for each send, or why not; a send repeated after its answer was lost finds its photo recorded. */
export async function photoPlace(
  ctx: ShopContext,
  input: PhotoInput,
  asked: unknown,
): Promise<
  Answer<{ id: string; path: string; thumbPath: string; recorded: boolean }>
> {
  return withShop(ctx, async (db, me) => {
    const id = uuid.safeParse(asked).success ? String(asked) : randomUUID();
    const before = await recordedAs(db, ctx, id, input.receptionId);
    if (before) return before.ok ? { ...before, id, recorded: true } : before;
    const problem = await placeFor(db, me.role, input);
    if (problem) return { ok: false, problem };
    // A send's own folder: one repeated while the first is still on its way never touches the first one's.
    const folder = `${ctx.shopId}/${input.receptionId}/${randomUUID()}`;
    return {
      ok: true,
      id,
      path: `${folder}/photo.jpg`,
      thumbPath: `${folder}/thumb.jpg`,
      recorded: false,
    };
  });
}

const PROBLEMS: Record<string, PhotoProblem> = {
  reception_photos_zone: "zona",
  reception_photos_shop_id_reception_id_fkey: "no-esta",
  reception_photos_pkey: "archivo",
};

/** Once Storage has both files: the row, the database's time; a draft's slot or damage takes its new photo in place of the old one. Answers the thumbnail recorded: another one's when a send repeated meanwhile recorded first. */
export async function recordPhoto(
  ctx: ShopContext,
  input: PhotoInput & {
    id: string;
    path: string;
    thumbPath: string;
    bytes: number;
    width: number;
    height: number;
  },
): Promise<Answer<{ replaced: boolean; thumbPath: string }>> {
  type Recorded = Answer<{ replaced: boolean; thumbPath: string }>;
  return withShop(ctx, async (db, me): Promise<Recorded> => {
    await holdReception(db, input.receptionId);
    const first = await recordedAs(db, ctx, input.id, input.receptionId);
    if (first)
      return first.ok
        ? { ok: true, replaced: false, thumbPath: first.thumbPath }
        : first;
    const problem = await placeFor(db, me.role, input);
    if (problem) return { ok: false, problem };
    const draft = await db.reception.count({
      where: { id: input.receptionId, status: "draft" },
    });
    if (draft && input.unmark) {
      // Unticking passes no step, as a move (bootstrap.sql, receptions_guard).
      await db.$executeRaw`SELECT set_config('app.moving', 'on', true)`;
      await db.reception.updateMany({
        where: { id: input.receptionId, status: "draft" },
        data: { photosNoneReason: null },
      });
    }
    const { count: replaced } =
      draft && (isGuided(input.slot) || input.slot === "damage")
        ? await db.receptionPhoto.deleteMany({
            where: {
              receptionId: input.receptionId,
              slot: input.slot,
              ...(input.slot === "damage" && { zone: input.zone }),
            },
          })
        : { count: 0 };
    await db.receptionPhoto.create({
      data: {
        shopId: ctx.shopId,
        id: input.id,
        receptionId: input.receptionId,
        slot: input.slot,
        zone: input.zone,
        caption: input.caption,
        path: input.path,
        thumbPath: input.thumbPath,
        bytes: input.bytes,
        width: input.width,
        height: input.height,
      },
      select: { id: true },
    });
    return { ok: true, replaced: replaced > 0, thumbPath: input.thumbPath };
  }).catch((e: unknown): Recorded => {
    if (e instanceof PhotoError) return { ok: false, problem: e.problem };
    // An erasure, a voiding or midnight meanwhile (the database's MB029, MB036).
    if (e instanceof CustomerErasedError)
      return { ok: false, problem: "borrado" };
    if (e instanceof CorrectionClosedError)
      return { ok: false, problem: "cerrada" };
    const known = PROBLEMS[dbFacts(e)?.constraint ?? ""];
    if (known) return { ok: false, problem: known };
    throw e;
  });
}

/** A draft's photo taken out; a received one's stays (the database's MB044). */
export async function removePhoto(
  ctx: ShopContext,
  receptionId: string,
  photoId: string,
): Promise<Answer<object>> {
  if (!uuid.safeParse(receptionId).success || !uuid.safeParse(photoId).success)
    return { ok: false, problem: "no-esta" };
  return withShop(ctx, async (db, me) => {
    if (!can(me.role, { action: "receiveVehicles" }))
      return { ok: false as const, problem: "cerrada" as const };
    await holdReception(db, receptionId);
    const r = await db.reception.findFirst({
      where: { id: receptionId },
      select: { status: true },
    });
    if (!r) return { ok: false as const, problem: "no-esta" as const };
    if (r.status !== "draft")
      return { ok: false as const, problem: "guardada" as const };
    await db.receptionPhoto.deleteMany({
      where: { id: photoId, receptionId },
    });
    return { ok: true as const };
  }).catch((e: unknown) => {
    if (e instanceof PhotoError) return { ok: false, problem: e.problem };
    throw e;
  });
}

/** A page's photos in step 7's order with their thumbnails' short links, signed as the person; a received one's say whether the customer saw them. */
export async function withThumbs(
  photos: {
    id: string;
    slot: PhotoSlot;
    zone: string | null;
    caption: string | null;
    thumbPath: string;
    seen: boolean;
  }[],
  who: { profileId: string },
  { received = false } = {},
): Promise<ShownPhoto[]> {
  const links = await signedLinks(
    photos.map((p) => p.thumbPath),
    THUMB_SECONDS,
    who,
  );
  return inStepOrder(photos).map((p) => ({
    id: p.id,
    slot: p.slot,
    zone: p.zone,
    caption: p.caption,
    thumb: links.get(p.thumbPath) ?? null,
    ...(received && { seen: p.seen }),
  }));
}

/** A photo's file, as its role may see it (R12, R16): the full one only when opened. */
export async function photoFile(ctx: ShopContext, photoId: string) {
  if (!uuid.safeParse(photoId).success) return null;
  return withShop(ctx, async (db) => {
    const p = await db.receptionPhoto.findFirst({
      where: { id: photoId },
      select: { path: true },
    });
    return p?.path ?? null;
  });
}

/** The files of the photos this person took out, deleted at once with their own session (Storage asks app.photo_file_gone); one that fails waits for the daily job. */
export async function dropTakenOut(ctx: ShopContext) {
  const due = await withJob(
    "photo_deletions",
    (tx) =>
      tx.$queryRaw<{ path: string }[]>`
      SELECT path FROM photo_deletions WHERE queued_by = ${ctx.profileId}::uuid ORDER BY queued_at LIMIT ${JOB_BATCH}`,
  );
  if (!due.length) return 0;
  const gone = await dropFiles(due.map((d) => d.path));
  if (!gone.length) return 0;
  return withJob(
    "photo_deletions",
    (tx) =>
      tx.$executeRaw`DELETE FROM photo_deletions WHERE path = ANY(${gone})`,
  );
}

/** The files whose rows went, deleted through Storage's API, oldest first; then their queue's rows (bootstrap.sql, section 18). The daily job first queues the files no photo names; an erasure takes only what its shop's queue holds with no one's name (F2-K). */
export async function drainPhotoDeletions({
  strays = false,
  erasedIn = null,
}: { strays?: boolean; erasedIn?: string | null } = {}) {
  if (strays)
    await withJob(
      "photo_deletions",
      (tx) => tx.$queryRaw`SELECT app.queue_stray_photo_files()`,
    );
  if (!removesFiles()) {
    logStep("job.photo_deletions", { skipped: "no_secret_key" });
    return 0;
  }
  const { deleted, batches } = await inBatches(async () => {
    const due = await withJob(
      "photo_deletions",
      (tx) =>
        tx.$queryRaw<{ path: string }[]>`
        SELECT path FROM photo_deletions
        WHERE ${erasedIn}::text IS NULL OR (queued_by IS NULL AND starts_with(path, ${erasedIn}::text || '/'))
        ORDER BY queued_at LIMIT ${JOB_BATCH}`,
    );
    if (!due.length) return 0;
    const paths = due.map((d) => d.path);
    // Outside the transaction: Storage is another service.
    await removeFiles(paths);
    return withJob(
      "photo_deletions",
      (tx) =>
        tx.$executeRaw`DELETE FROM photo_deletions WHERE path = ANY(${paths})`,
    );
  });
  logStep("job.photo_deletions", { deleted, batches });
  return deleted;
}
