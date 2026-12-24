import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { CodeLimitError, LinkLimitError, mapDbError } from "./errors";
import type { ShopOfferRow } from "./identity";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// Someone signed out, as app_guest: no person, only what a shop invitation's link offers.

type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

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

// Past the IP's tries the database refuses every link (MB046): "limit", whichever the call.
const limited = <T>(p: Promise<T>): Promise<T | "limit"> =>
  p.catch((e: unknown) => {
    if (e instanceof LinkLimitError) return "limit" as const;
    throw e;
  });

// The page before a link's code (F2-J4, app.link_gate): the shop, the address masked, the code's and the session's state; nothing of the reception.
type GateRow = {
  shop_name: string;
  shop_phone: string;
  shop_whatsapp: boolean;
  // Null when the customer has no address: no code can go.
  email_masked: string | null;
  // The latest code's end, while it still works.
  code_until: Date | null;
  // When another code may go: none yet, or a moment already past, sends now.
  next_code_at: Date | null;
  session: boolean;
  // Its code is recent enough for «Acepto» (app.link_code_fresh).
  fresh: boolean;
  // Ten wrong codes in a row (app.link_wrong_codes): only a new link opens again.
  locked: boolean;
};
export const gateForGuest = (
  linkHash: string,
  ipHash: string,
  sessionHash: string,
) =>
  limited(
    withGuest(
      (tx) => tx.$queryRaw<GateRow[]>`
        SELECT * FROM app.link_gate(${linkHash}, ${ipHash}, ${sessionHash})`,
    ).then((rows) => rows[0] ?? null),
  );

// «Enviarme el código» (app.link_code_new): the code's row and where it goes, or why none went.
type NewCodeRow =
  | { answer: "enviado"; code: string; email: string; shop_name: string }
  | {
      answer: "espera" | "sin-correo" | "bloqueado";
      code: null;
      email: null;
      shop_name: string;
    };
export const newCodeForGuest = (
  linkHash: string,
  ipHash: string,
  codeHash: string,
) =>
  limited(
    withGuest(
      (tx) => tx.$queryRaw<NewCodeRow[]>`
        SELECT * FROM app.link_code_new(${linkHash}, ${ipHash}, ${codeHash})`,
    ).then((rows) => rows[0] ?? null),
  );

// The provider refused it (app.link_code_failed): it never works, and still counts; a void function, run and never read.
export const codeFailedForGuest = (linkHash: string, code: string) =>
  withGuest(
    (tx) => tx.$executeRaw`
      SELECT app.link_code_failed(${linkHash}, ${code}::uuid)`,
  );

// «Confirmar» (app.link_code_check): "ok" starts the session whose hash is given in the place of this browser's current one, "recordado" for 7 days.
type CodeAnswer =
  "ok" | "recordado" | "mal" | "agotado" | "vencido" | "bloqueado";
export const checkCodeForGuest = (
  linkHash: string,
  ipHash: string,
  codeHash: string,
  sessionHash: string,
  remember: boolean,
  currentHash: string,
) =>
  limited(
    withGuest(
      (tx) => tx.$queryRaw<{ answer: CodeAnswer | null }[]>`
        SELECT app.link_code_check(${linkHash}, ${ipHash}, ${codeHash}, ${sessionHash}, ${remember}, ${currentHash}) AS answer`,
    ).then((rows) => rows[0]?.answer ?? null),
  );

// «Salir» (app.link_session_end).
export const endSessionForGuest = (linkHash: string, sessionHash: string) =>
  withGuest(
    (tx) => tx.$executeRaw`
      SELECT app.link_session_end(${linkHash}, ${sessionHash})`,
  );

// A live link's receipt within the browser's session, or none; counted and limited by the database, which keeps the key's hash for Storage (app.reception_receipt).
export const receiptForGuest = (
  linkHash: string,
  ipHash: string,
  keyHash: string,
  sessionHash: string,
) =>
  limited(
    withGuest(
      (tx) => tx.$queryRaw<ReceiptRow[]>`
        SELECT * FROM app.reception_receipt(${linkHash}, ${ipHash}, ${keyHash}, ${sessionHash})`,
    ).then((rows) => rows[0] ?? null),
  );

// The customer's «Acepto» within their session (app.reception_accept): its answer, "sesion" once the session ended, "renovar" when its code is older than 30 minutes, none for a link that is not live.
export type AcceptAnswer =
  "aceptada" | "ya" | "anulada" | "nombre" | "cambio" | "sesion" | "renovar";
export const acceptForGuest = (
  linkHash: string,
  ipHash: string,
  sessionHash: string,
  name: string,
  seen: string,
  noticeVersion: string,
) =>
  limited(
    withGuest(
      (tx) => tx.$queryRaw<{ answer: AcceptAnswer | null }[]>`
        SELECT app.reception_accept(${linkHash}, ${ipHash}, ${sessionHash}, ${name}, ${seen}, ${noticeVersion}) AS answer`,
    ).then((rows) => rows[0]?.answer ?? null),
  );

// A full photo's file within the browser's session, or none (app.reception_receipt_photo).
export const receiptPhotoForGuest = (
  linkHash: string,
  ipHash: string,
  photoId: string,
  keyHash: string,
  sessionHash: string,
) =>
  limited(
    withGuest(
      (tx) => tx.$queryRaw<{ file: string | null }[]>`
        SELECT app.reception_receipt_photo(${linkHash}, ${ipHash}, ${photoId}::uuid, ${keyHash}, ${sessionHash}) AS file`,
    ).then((rows) => rows[0]?.file ?? null),
  );
