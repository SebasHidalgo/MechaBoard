import "server-only";
import { z } from "zod";
import { requestOrigin } from "./rules";

// The code step of the email sign-in (/entrar/codigo). The address waits in an httpOnly cookie,
// never in the URL, for as long as Auth's code lives; with it, when the code went out.
export const CODE_COOKIE = "mechaboard_code";
// supabase/auth/config.json, otp_expiry_seconds (tests/unit/code-step.test.ts keeps them equal).
/** @internal */
export const CODE_SECONDS = 600;

// "Otro código" waits this long after each send (Auth refuses earlier requests anyway). The server
// counts it from the cookie, so the button is right before the page's scripts run.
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

const held = z.object({ email: z.email(), sentAt: z.number() });
type Held = z.infer<typeof held>;

export const holdCode = (email: string, sentAt: number) =>
  Buffer.from(JSON.stringify({ email, sentAt })).toString("base64url");

export function heldCode(value: string | undefined): Held | null {
  if (!value) return null;
  try {
    const parsed = held.safeParse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Why a code was refused, from Auth's error code. Auth answers a wrong code and an expired one
// with the same `otp_expired`; the time the code went out tells them apart.
type CodeRefusal = { reason: string; message: string };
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
      return {
        reason: "too_many_codes",
        message:
          "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
      };
    default:
      return null;
  }
}
