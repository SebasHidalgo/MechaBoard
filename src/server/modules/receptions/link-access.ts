import "server-only";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import { cache } from "react";
import {
  checkCodeForGuest,
  codeFailedForGuest,
  endSessionForGuest,
  gateForGuest,
  newCodeForGuest,
} from "@/server/db";
import { phoneE164 } from "@/lib/normalize";
import { sendLinkCodeEmail } from "@/server/email/link-code";
import { hashIp, serverKey } from "@/server/ip";
import { logFailure, logStep } from "@/server/log";
import { hashToken, linkHashOf, overLimit, sessionHashOf } from "./link-token";

// The link's own layer (docs/f2.md, R10, F2-J4): a code by email before the page, then a session in one browser; F4's quotes reuse it.

/** The session's cookie, one per link: its path is the link's own. */
export const SESSION_COOKIE = "mb_enlace";
/** How long a session lasts, and on a remembered device (F2-J5), as the database's link_sessions holds them. @internal */
export const SESSION_MINUTES = 30;
/** @internal */
export const REMEMBER_DAYS = 7;
/** The code's wrong tries and the codes an hour per link, as the database's own (app.link_code_tries, app.link_codes_per_hour). @internal */
export const CODE_TRIES = 5;
/** @internal */
export const LINK_CODES_PER_HOUR = 5;

/** The cookie's options: this link's pages only, never read by scripts, sent on a link opened from a chat. */
export const sessionCookie = (
  token: string,
  secure: boolean,
  remembered: boolean,
) => ({
  name: SESSION_COOKIE,
  path: `/r/${token}`,
  httpOnly: true,
  secure,
  sameSite: "lax" as const,
  maxAge: remembered ? REMEMBER_DAYS * 24 * 3600 : SESSION_MINUTES * 60,
});

// Keyed with the server's own key for codes: the database never holds one it could test offline.
const codeHash = (linkHash: string, code: string) =>
  createHmac("sha256", serverKey("link-code"))
    .update(`${linkHash}:${code}`)
    .digest("hex");

/** A code as typed or pasted: its 6 digits, spaces and dashes aside; null when it is not one. */
function codeTyped(typed: string) {
  const digits = typed.normalize("NFKC").replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

export type Gate = {
  shopName: string;
  shopPhone: string;
  shopWhatsapp: boolean;
  email: string | null;
  codeUntil: Date | null;
  nextCodeAt: Date | null;
  session: boolean;
  fresh: boolean;
  locked: boolean;
};

/** The page before the code: the shop, the address masked, the code's, the lock's and this browser's session's state; none for a wrong or ended link, "limit" past the IP's tries. Once a request. */
export const gateOf = cache(
  async (
    token: string,
    ip: string,
    session: string | undefined,
  ): Promise<Gate | "limit" | null> => {
    const ipHash = hashIp(ip);
    if (await overLimit(ipHash)) return "limit";
    const row = await gateForGuest(
      linkHashOf(token),
      ipHash,
      sessionHashOf(session),
    );
    if (row === "limit" || row === null) return row;
    return {
      shopName: row.shop_name,
      // Stored as 2222-3333: international, for «Llamar» and WhatsApp's link.
      shopPhone: phoneE164(row.shop_phone) ?? row.shop_phone,
      shopWhatsapp: row.shop_whatsapp,
      email: row.email_masked,
      codeUntil: row.code_until,
      nextCodeAt: row.next_code_at,
      session: row.session,
      fresh: row.fresh,
      locked: row.locked,
    };
  },
);

type SendAnswer =
  "enviado" | "espera" | "sin-correo" | "no-salio" | "bloqueado";

/** «Enviarme el código»: a new code to the customer's address now, within the link's limits; "no-salio" when the provider refused it. */
export async function sendCode(
  token: string,
  ip: string,
): Promise<SendAnswer | "limit" | null> {
  const ipHash = hashIp(ip);
  if (await overLimit(ipHash)) return "limit";
  const linkHash = linkHashOf(token);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const made = await newCodeForGuest(
    linkHash,
    ipHash,
    codeHash(linkHash, code),
  );
  if (made === "limit" || made === null) return made;
  if (made.answer !== "enviado") return made.answer;
  try {
    await sendLinkCodeEmail({ to: made.email, shopName: made.shop_name, code });
  } catch (e) {
    await codeFailedForGuest(linkHash, made.code);
    // The provider's words may hold the address: only the error's kind.
    logFailure("link.code_not_sent", {
      error: e instanceof Error ? e.name : typeof e,
    });
    return "no-salio";
  }
  logStep("link.code_sent");
  return "enviado";
}

/** «Confirmar»: the latest code once; a right one starts a session, in the place of this browser's `current` one, whose token goes to the cookie alone. */
export async function checkCode(
  token: string,
  ip: string,
  typed: string,
  { remember, current }: { remember: boolean; current: string | undefined },
): Promise<
  | { answer: "ok"; session: string; remembered: boolean }
  | { answer: "formato" | "mal" | "agotado" | "vencido" | "bloqueado" }
  | "limit"
  | null
> {
  const code = codeTyped(typed);
  if (!code) return { answer: "formato" };
  const ipHash = hashIp(ip);
  if (await overLimit(ipHash)) return "limit";
  const linkHash = linkHashOf(token);
  const session = randomBytes(32).toString("base64url");
  const answer = await checkCodeForGuest(
    linkHash,
    ipHash,
    codeHash(linkHash, code),
    hashToken(session),
    remember,
    sessionHashOf(current),
  );
  if (answer === "limit" || answer === null) return answer;
  logStep("link.code_checked", { answer });
  return answer === "ok" || answer === "recordado"
    ? { answer: "ok", session, remembered: answer === "recordado" }
    : { answer };
}

/** «Salir»: this browser's session on the link ends now. */
export async function endSession(token: string, session: string | undefined) {
  await endSessionForGuest(linkHashOf(token), sessionHashOf(session));
  logStep("link.session_ended");
}
