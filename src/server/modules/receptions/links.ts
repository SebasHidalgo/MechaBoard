import "server-only";
import { randomBytes } from "node:crypto";
import { cache } from "react";
import { z } from "zod";
import {
  acceptForGuest,
  type AcceptAnswer,
  CustomerEmailMissingError,
  CustomerErasedError,
  inBatches,
  JOB_BATCH,
  LinkNotAllowedError,
  receiptForGuest,
  receiptPhotoForGuest,
  type ReceiptRow,
  withJob,
  withShop,
  type ShopContext,
} from "@/server/db";
import { NOTICE } from "@/lib/customer-notice";
import { phoneE164 } from "@/lib/normalize";
import { hashIp } from "@/server/ip";
import { logStep } from "@/server/log";
import {
  guestSignedLinks,
  PHOTO_SECONDS,
  THUMB_SECONDS,
} from "@/server/photos/storage";
import { assertCan, can } from "@/shared/permissions";
import { contactsOf, namesOf } from "../customers/customers";
import { customerEmail } from "../customers/schemas";
import { hashToken, linkHashOf, overLimit, sessionHashOf } from "./link-token";

// The customer's link (docs/f2.md, R10, F2-J): a token shown once, only its hash kept; opened signed out after a code (F2-J4), tried at a limited pace.

const uuid = z.uuid();

/** What WhatsApp's message needs (src/lib/receipt-link.ts), for a customer whose phone offers it now. */
type WhatsAppTo = {
  phone: string;
  shopName: string;
  plate: string;
  noPlate: boolean;
  estimatedAt: Date | null;
  pending: boolean;
};

/** Makes the customer's link to a received reception whose customer has an email, where its code goes (F2-J4); the one before ends at once (R10). The token goes to the screen once and is never kept; WhatsApp's message only for a phone that offers it now (R1, F2-J2), and a send by WhatsApp to any other makes no link. */
export async function makeLink(
  ctx: ShopContext,
  receptionId: string,
  { byWhatsApp = false } = {},
): Promise<
  | { ok: true; id: string; token: string; whatsapp: WhatsAppTo | null }
  | {
      ok: false;
      code:
        | "recepcion.no-esta"
        | "recepcion.anulada"
        | "cliente.borrado"
        | "cliente.sin-correo"
        | "cliente.sin-whatsapp";
    }
> {
  if (!uuid.safeParse(receptionId).success)
    return { ok: false, code: "recepcion.no-esta" };
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "sendReceptionLink" });
    const r = await db.reception.findFirst({
      where: { id: receptionId },
      select: {
        status: true,
        customerId: true,
        promisedAt: true,
        acceptedVia: true,
        acceptedAt: true,
        plateSnapshot: true,
        vehicle: { select: { plate: true, noPlate: true } },
        customer: { select: { erasedAt: true } },
      },
    });
    if (!r || r.status === "draft")
      return { ok: false as const, code: "recepcion.no-esta" as const };
    if (r.status === "voided")
      return { ok: false as const, code: "recepcion.anulada" as const };
    if (r.customer.erasedAt)
      return { ok: false as const, code: "cliente.borrado" as const };
    // The phone, whether it offers WhatsApp, and the email, in one statement: one snapshot, so never one phone's WhatsApp on another.
    const [to] = await db.$queryRaw<
      { whatsapp: boolean; phone: string | null; email: string | null }[]
    >`
      SELECT c.has_whatsapp AS whatsapp, k.phone, k.email
      FROM customers c LEFT JOIN LATERAL app.customer_contacts(ARRAY[c.id]) k ON true
      WHERE c.id = ${r.customerId}::uuid`;
    if (!to?.email)
      return { ok: false as const, code: "cliente.sin-correo" as const };
    if (byWhatsApp && !to.whatsapp)
      return { ok: false as const, code: "cliente.sin-whatsapp" as const };
    const token = randomBytes(32).toString("base64url");
    const [{ id }] = await db.$queryRaw<{ id: string }[]>`
      INSERT INTO reception_links (shop_id, reception_id, token_hash)
      VALUES (${ctx.shopId}::uuid, ${receptionId}::uuid, ${hashToken(token)})
      RETURNING id`;
    let whatsapp: WhatsAppTo | null = null;
    if (to.whatsapp && to.phone) {
      const shop = await db.shop.findUniqueOrThrow({
        where: { id: ctx.shopId },
        select: { name: true },
      });
      whatsapp = {
        phone: to.phone,
        shopName: shop.name,
        plate: r.plateSnapshot ?? r.vehicle.plate,
        noPlate: r.vehicle.noPlate,
        estimatedAt: r.promisedAt,
        pending: r.acceptedVia === "link" && r.acceptedAt === null,
      };
    }
    return { ok: true as const, id, token, whatsapp };
  }).catch((e: unknown) => {
    // Voided, erased or the email removed between the read and the write: the guard's answer, said as the read's.
    if (e instanceof CustomerErasedError)
      return { ok: false as const, code: "cliente.borrado" as const };
    if (e instanceof CustomerEmailMissingError)
      return { ok: false as const, code: "cliente.sin-correo" as const };
    if (e instanceof LinkNotAllowedError)
      return { ok: false as const, code: "recepcion.anulada" as const };
    throw e;
  });
}

/** Ends a reception's live link now, recording who and when; false when it had already ended. */
export async function revokeLink(
  ctx: ShopContext,
  receptionId: string,
  linkId: string,
): Promise<boolean> {
  if (!uuid.safeParse(receptionId).success || !uuid.safeParse(linkId).success)
    return false;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "sendReceptionLink" });
    const { count } = await db.receptionLink.updateMany({
      where: { id: linkId, receptionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  });
}

type LinkLine = {
  id: string;
  // Null for someone who has left the shop.
  madeBy: string | null;
  madeAt: Date;
  expiresAt: Date;
  revokedBy: string | null;
  revokedAt: Date | null;
  // Ended by the next link, made in the same moment («Reenviar enlace», F2-J2).
  replaced: boolean;
  // Ten wrong codes in a row (F2-J5): it opens nothing more, and only a new link does.
  lockedAt: Date | null;
};

/** The reception's link panel, for the roles that send links only (null for any other): each link newest first with who made and revoked or replaced it and when, and when wrong codes locked it (F2-J5), whether a new one may be made, whether the customer has the email its code needs (F2-J4), and whether WhatsApp is offered. */
export async function linkPanel(ctx: ShopContext, receptionId: string) {
  if (!uuid.safeParse(receptionId).success) return null;
  return withShop(ctx, async (db, me) => {
    if (!can(me.role, { action: "sendReceptionLink" })) return null;
    const r = await db.reception.findFirst({
      where: { id: receptionId, status: { in: ["received", "voided"] } },
      select: {
        status: true,
        customer: { select: { id: true, erasedAt: true, hasWhatsapp: true } },
        links: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            createdBy: true,
            createdAt: true,
            expiresAt: true,
            revokedAt: true,
            revokedBy: true,
            lockedAt: true,
          },
        },
      },
    });
    if (!r) return null;
    const erased = r.customer.erasedAt !== null;
    const contact = erased
      ? undefined
      : (await contactsOf(db, [r.customer.id], false)).get(r.customer.id);
    const names = await namesOf(
      db,
      r.links.flatMap((l) => [l.createdBy, l.revokedBy]),
    );
    const madeAt = new Set(r.links.map((l) => l.createdAt.getTime()));
    const lines: LinkLine[] = r.links.map((l) => ({
      id: l.id,
      madeBy: (l.createdBy && names.get(l.createdBy)) ?? null,
      madeAt: l.createdAt,
      expiresAt: l.expiresAt,
      lockedAt: l.lockedAt,
      // A link revoked after it expired (a new one, an erasure) says it expired.
      ...(l.revokedAt && l.revokedAt < l.expiresAt
        ? {
            revokedBy: (l.revokedBy && names.get(l.revokedBy)) ?? null,
            revokedAt: l.revokedAt,
            // The guard ends the live link in the new one's transaction: one now() for both.
            replaced: madeAt.has(l.revokedAt.getTime()),
          }
        : { revokedBy: null, revokedAt: null, replaced: false }),
    }));
    return {
      lines,
      // Why no new link: voided, or its customer erased (R16).
      closed:
        r.status === "voided"
          ? ("anulada" as const)
          : erased
            ? ("borrado" as const)
            : null,
      whatsapp: r.customer.hasWhatsapp,
      email: !!contact?.email,
    };
  });
}

/** «Enlace del cliente» for a customer without an email (F2-J4): theirs from now on, saved as an edit with its history line; one added meanwhile is kept. */
export async function addLinkEmail(
  ctx: ShopContext,
  receptionId: string,
  typed: string,
): Promise<
  | { ok: true }
  | {
      ok: false;
      code:
        | "recepcion.no-esta"
        | "recepcion.anulada"
        | "cliente.borrado"
        | "cliente.con-correo"
        | "email"
        | "email.formato";
    }
> {
  if (!uuid.safeParse(receptionId).success)
    return { ok: false, code: "recepcion.no-esta" };
  const parsed = customerEmail.safeParse(typed);
  if (!parsed.success) return { ok: false, code: "email.formato" };
  if (!parsed.data) return { ok: false, code: "email" };
  const email = parsed.data;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    const r = await db.reception.findFirst({
      where: { id: receptionId, status: { in: ["received", "voided"] } },
      select: {
        status: true,
        customerId: true,
        customer: { select: { erasedAt: true } },
      },
    });
    if (!r) return { ok: false as const, code: "recepcion.no-esta" as const };
    // A voided one takes no link, so no email for it (F2-K2).
    if (r.status === "voided")
      return { ok: false as const, code: "recepcion.anulada" as const };
    if (r.customer.erasedAt)
      return { ok: false as const, code: "cliente.borrado" as const };
    // Held until the edit records, as the customer's own page holds it.
    await db.$queryRaw`SELECT 1 FROM customers WHERE id = ${r.customerId}::uuid FOR UPDATE`;
    if ((await contactsOf(db, [r.customerId], false)).get(r.customerId)?.email)
      return { ok: false as const, code: "cliente.con-correo" as const };
    await db.customer.updateMany({
      where: { id: r.customerId },
      data: { email },
    });
    return { ok: true as const };
  });
}

export type Receipt = Omit<ReceiptRow, "photos"> & {
  photos: (Omit<ReceiptRow["photos"][number], "thumb_path"> & {
    thumb: string | null;
  })[];
};

/** What a customer's link opens within this browser's session (F2-J4), or none for a wrong or ended link or session (the same answer); "limit" past the IP's tries. Once a request, its thumbnails signed for the page's life. */
export const receiptOf = cache(
  async (
    token: string,
    ip: string,
    session: string | undefined,
  ): Promise<Receipt | "limit" | null> => {
    const ipHash = hashIp(ip);
    if (await overLimit(ipHash)) return "limit";
    const linkHash = linkHashOf(token);
    const key = randomBytes(32).toString("base64url");
    const row = await receiptForGuest(
      linkHash,
      ipHash,
      hashToken(key),
      sessionHashOf(session),
    );
    if (row === "limit" || row === null) return row;
    const links = await guestSignedLinks(
      row.photos.map((p) => p.thumb_path),
      THUMB_SECONDS,
      key,
    );
    return {
      ...row,
      // Stored as 2222-3333: international, for «Llamar» and WhatsApp's link.
      shop_phone: phoneE164(row.shop_phone) ?? row.shop_phone,
      photos: row.photos.map(({ thumb_path, ...p }) => ({
        ...p,
        thumb: links.get(thumb_path) ?? null,
      })),
    };
  },
);

/** The customer's «Acepto» through their link (F2-J3), within their session (F2-J4): once, the name typed, as the page showed it; "sesion" once it ended, none for a wrong or ended link, "limit" past the IP's tries. */
export async function acceptReceipt(
  token: string,
  ip: string,
  session: string | undefined,
  name: string,
  seen: string,
): Promise<AcceptAnswer | "limit" | null> {
  const ipHash = hashIp(ip);
  if (await overLimit(ipHash)) return "limit";
  const answer = await acceptForGuest(
    linkHashOf(token),
    ipHash,
    sessionHashOf(session),
    name,
    seen,
    NOTICE.version,
  );
  if (answer === "aceptada") logStep("receipt.accepted");
  return answer;
}

/** A full photo through a customer's link within its session, signed for a minute, only when opened; the same none for any miss. */
export async function receiptPhoto(
  token: string,
  ip: string,
  photoId: string,
  session: string | undefined,
): Promise<string | "limit" | null> {
  const ipHash = hashIp(ip);
  if (await overLimit(ipHash)) return "limit";
  const linkHash = linkHashOf(token);
  const photo = uuid.safeParse(photoId).success
    ? photoId
    : "00000000-0000-4000-8000-000000000000";
  const key = randomBytes(32).toString("base64url");
  const file = await receiptPhotoForGuest(
    linkHash,
    ipHash,
    photo,
    hashToken(key),
    sessionHashOf(session),
  );
  if (file === "limit" || file === null) return file;
  return (await guestSignedLinks([file], PHOTO_SECONDS, key)).get(file) ?? null;
}

/** /privacidad: no try is kept past the hour the limit counts, nor a key for Storage past its two minutes, nor a code past its hour and its day in Costa Rica or a session past its end (F2-J4, F2-J5), give or take the day the job waits. */
export async function deleteOldLinkTries() {
  const tries = await inBatches(() =>
    withJob(
      "link_try_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM link_tries WHERE id IN (
          SELECT id FROM link_tries ORDER BY created_at LIMIT ${JOB_BATCH})`,
    ),
  );
  const keys = await inBatches(() =>
    withJob(
      "link_try_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM link_file_keys WHERE key_hash IN (
          SELECT key_hash FROM link_file_keys ORDER BY expires_at LIMIT ${JOB_BATCH})`,
    ),
  );
  const codes = await inBatches(() =>
    withJob(
      "link_try_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM link_codes WHERE (shop_id, id) IN (
          SELECT shop_id, id FROM link_codes ORDER BY created_at LIMIT ${JOB_BATCH})`,
    ),
  );
  const sessions = await inBatches(() =>
    withJob(
      "link_try_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM link_sessions WHERE (shop_id, id) IN (
          SELECT shop_id, id FROM link_sessions ORDER BY expires_at LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.link_try_retention", {
    deleted: tries.deleted,
    keys: keys.deleted,
    codes: codes.deleted,
    sessions: sessions.deleted,
    batches: tries.batches + keys.batches + codes.batches + sessions.batches,
  });
  return tries.deleted + keys.deleted + codes.deleted + sessions.deleted;
}
