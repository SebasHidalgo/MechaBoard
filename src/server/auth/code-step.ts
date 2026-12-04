import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { serverKey } from "@/server/ip";
import { requestOrigin } from "./rules";

// The address waiting for its code, never in the URL (docs/tenancy.md, "Outside a shop context").
export const CODE_COOKIE = "mechaboard_code";
/** @internal */
export const CODE_SECONDS = 600; // otp_expiry_seconds in supabase/auth/config.json (a test keeps them equal)

// "Otro código" waits this long after each send, counted on the server so it holds before scripts.
export const RESEND_AFTER = 60;
export const resendWait = (sentAt: number, now = Date.now()) =>
  Math.max(0, Math.ceil((sentAt + RESEND_AFTER * 1000 - now) / 1000));

export const codeCookie = (headers: Headers) =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(headers)?.protocol === "https:",
    path: "/entrar",
    maxAge: CODE_SECONDS,
  }) as const;

// `masked`: asked from a shop invitation's link, whose page never shows the address in full.
const held = z.object({
  email: z.email(),
  sentAt: z.number(),
  masked: z.literal(true).optional(),
});
type Held = z.infer<typeof held>;

// An invitation's address travels sealed (AES-GCM), so whoever holds the link never reads it in full.
const SEALED = "m.";
const seal = (text: string) => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", serverKey("code-cookie"), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `${SEALED}${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url")}`;
};
const unseal = (value: string) => {
  const raw = Buffer.from(value.slice(SEALED.length), "base64url");
  const d = createDecipheriv(
    "aes-256-gcm",
    serverKey("code-cookie"),
    raw.subarray(0, 12),
  );
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString(
    "utf8",
  );
};

export const holdCode = (email: string, sentAt: number, masked = false) => {
  const text = JSON.stringify({ email, sentAt, ...(masked && { masked }) });
  return masked ? seal(text) : Buffer.from(text).toString("base64url");
};

export function heldCode(value: string | undefined): Held | null {
  if (!value) return null;
  try {
    const text = value.startsWith(SEALED)
      ? unseal(value)
      : Buffer.from(value, "base64url").toString("utf8");
    const parsed = held.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Auth answers a wrong code and an expired one alike (otp_expired); the send time tells them apart.
type CodeRefusal = { reason: string; message: string };
export const TOO_MANY_CODES: CodeRefusal = {
  reason: "too_many_codes",
  message: "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
};
// Our own hour's limit, per IP and per address, before Auth is asked (src/server/modules/signin/limit.ts).
export const CODE_LIMIT: CodeRefusal = {
  reason: "code_limit",
  message:
    "Ya se pidieron muchos códigos en la última hora. Espere un rato y vuelva a intentarlo.",
};
export function codeRefusal(
  code: string | undefined,
  sentAt: number,
  now = Date.now(),
): CodeRefusal | null {
  switch (code) {
    case "otp_expired":
      return now - sentAt >= CODE_SECONDS * 1000
        ? {
            reason: "expired_code",
            message: "Ese código venció. Pida uno nuevo.",
          }
        : {
            reason: "wrong_code",
            message: "Ese código no es correcto. Revíselo o pida otro.",
          };
    case "over_request_rate_limit":
      return {
        reason: "too_many_tries",
        message:
          "Demasiados intentos seguidos. Espere unos minutos y vuelva a probar.",
      };
    case "over_email_send_rate_limit":
      return TOO_MANY_CODES;
    default:
      return null;
  }
}
