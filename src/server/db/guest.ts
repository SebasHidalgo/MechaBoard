import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { CodeLimitError, LinkLimitError, mapDbError } from "./errors";
import type { ShopOfferRow } from "./identity";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// Someone signed out, as app_guest: no person, only what a shop invitation's link offers.

type Tx = Pick<PrismaClient, "$queryRaw">;

/** @internal */
export async function withGuest<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_guest', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

// Under the IP hash's lock, then the address's, as the database's guard: counts, then saves below both limits and past the address's minute.
export async function saveCodeRequest(
  ipHash: string,
  emailHash: string,
  since: Date,
  limits: { ip: number; email: number },
): Promise<"saved" | "ip" | "email" | "soon"> {
  return withGuest(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`code_requests:ip:${ipHash}`})), pg_advisory_xact_lock(hashtext(${`code_requests:email:${emailHash}`}))) AS l`;
    const [n] = await tx.$queryRaw<
      { by_ip: number; by_email: number; email_wait: number }[]
    >`
      SELECT by_ip, by_email, email_wait FROM app.code_requests_since(${ipHash}, ${emailHash}, ${since})`;
    if (n.by_ip >= limits.ip) return "ip";
    if (n.by_email >= limits.email) return "email";
    if (n.email_wait > 0) return "soon";
    await tx.$queryRaw`INSERT INTO code_requests (ip_hash, email_hash) VALUES (${ipHash}, ${emailHash}) RETURNING 1`;
    return "saved";
  }).catch((e: unknown) => {
    // Only a write the server's count did not see meets the guard: the minute as itself, a full hour as the IP's, which says nothing of the address.
    if (e instanceof CodeLimitError)
      return e.reason === "code_request_too_soon" ? "soon" : "ip";
    throw e;
  });
}

// What a shop invitation's link offers someone signed out (app.shop_invitation_offer).
export const shopOfferForGuest = async (hash: string) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<ShopOfferRow[]>`
        SELECT * FROM app.shop_invitation_offer(${hash}::text)`,
    )
  )[0];

// Whether a code may go to an address (app.sign_in_allowed): yes or no, nothing else.
export const signInAllowed = async (address: string) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app.sign_in_allowed(${address}) AS ok`,
    )
  )[0].ok;

// Allows a team link's sign-up for ten minutes (app.allow_signup), by address or, for Google, by the link alone: true while the link is open for it.
export const allowTeamSignUp = async (
  linkHash: string,
  address: string | null,
) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app.allow_signup(${linkHash}, ${address}) AS ok`,
    )
  )[0].ok;

// A customer's link (F2-J), as app.reception_receipt returns it: the receipt's fields alone.
export type ReceiptRow = {
  shop_name: string;
  shop_phone: string;
  number: number;
  status: "received" | "voided";
  received_at: Date;
  voided_at: Date | null;
  plate: string;
  no_plate: boolean;
  vehicle_type: string;
  make: string | null;
  model: string | null;
  year: number | null;
  color: string | null;
  reported: string | null;
  odometer_km: number | null;
  odometer_unreadable: boolean;
  fuel: number | null;
  fuel_unreadable: boolean;
  damage_drawing: string | null;
  damages: Prisma.JsonValue;
  belongings: Prisma.JsonValue;
  belongings_note: string | null;
  photos_none_reason: string | null;
  // The estimated date, none until set (F2-J3) and none for a voided reception.
  promised_at: Date | null;
  // When the estimated date shown was set.
  estimate_set_at: Date | null;
  // Received, waiting for the customer's «Acepto» through this link (F2-J3).
  pending: boolean;
  // What the page showed, sent back with «Acepto»: the reception's revision and its photos' count.
  seen: string;
  // The shop's phone offers WhatsApp: a mobile, or a landline marked so (F2-J3).
  shop_whatsapp: boolean;
  accepted_via: "counter" | "link" | null;
  accepted_by: string | null;
  accepted_at: Date | null;
  terms_version: string | null;
  terms_text: string | null;
  expires_at: Date;
  corrected: Record<string, string>;
  photos: {
    id: string;
    slot: string;
    zone: string | null;
    caption: string | null;
    thumb_path: string;
    // False for one added after the customer accepted (R9).
    seen: boolean;
  }[];
};

// How many links an IP's hash tried and missed since then (app.link_tries_since).
export const linkTriesSince = async (ipHash: string, since: Date) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<{ n: number }[]>`
        SELECT app.link_tries_since(${ipHash}, ${since}) AS n`,
    )
  )[0].n;

// A live link's receipt, or none; counted and limited by the database, which keeps the key's hash for Storage (app.reception_receipt).
export const receiptForGuest = async (
  linkHash: string,
  ipHash: string,
  keyHash: string,
): Promise<ReceiptRow | "limit" | null> =>
  withGuest(
    (tx) => tx.$queryRaw<ReceiptRow[]>`
      SELECT * FROM app.reception_receipt(${linkHash}, ${ipHash}, ${keyHash})`,
  ).then(
    (rows) => rows[0] ?? null,
    (e: unknown) => {
      if (e instanceof LinkLimitError) return "limit";
      throw e;
    },
  );

// The customer's «Acepto» through a live link (app.reception_accept): its answer, or none for a link that is not live.
export type AcceptAnswer = "aceptada" | "ya" | "anulada" | "nombre" | "cambio";
export const acceptForGuest = async (
  linkHash: string,
  ipHash: string,
  name: string,
  seen: string,
): Promise<AcceptAnswer | "limit" | null> =>
  withGuest(
    (tx) => tx.$queryRaw<{ answer: AcceptAnswer | null }[]>`
      SELECT app.reception_accept(${linkHash}, ${ipHash}, ${name}, ${seen}) AS answer`,
  ).then(
    (rows) => rows[0]?.answer ?? null,
    (e: unknown) => {
      if (e instanceof LinkLimitError) return "limit";
      throw e;
    },
  );

// A full photo's file through a live link, or none (app.reception_receipt_photo).
export const receiptPhotoForGuest = async (
  linkHash: string,
  ipHash: string,
  photoId: string,
  keyHash: string,
): Promise<string | "limit" | null> =>
  withGuest(
    (tx) => tx.$queryRaw<{ file: string | null }[]>`
      SELECT app.reception_receipt_photo(${linkHash}, ${ipHash}, ${photoId}::uuid, ${keyHash}) AS file`,
  ).then(
    (rows) => rows[0]?.file ?? null,
    (e: unknown) => {
      if (e instanceof LinkLimitError) return "limit";
      throw e;
    },
  );
