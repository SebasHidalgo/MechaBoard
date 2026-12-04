import "server-only";
import { renderSVG } from "uqr";
import { z } from "zod";
import { requestOrigin } from "./rules";
import { seal, unseal } from "./sealed";

// The app being set up (decision 2 of F1-K's questions): its factor and otpauth address, sealed for 10 minutes.
export const ENROL_COOKIE = "mechaboard_factor";
export const enrolCookie = (headers: Headers) =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(headers)?.protocol === "https:",
    path: "/admin/seguridad",
    maxAge: 600,
  }) as const;

const held = z.object({
  factorId: z.uuid(),
  uri: z.string().startsWith("otpauth://totp/"),
});
export const sealEnrolment = (e: z.infer<typeof held>) =>
  seal("enrolment", JSON.stringify(e));

export function openEnrolment(value: string | undefined) {
  if (!value) return null;
  try {
    const e = held.safeParse(JSON.parse(unseal("enrolment", value)));
    if (!e.success) return null;
    const secret = new URL(e.data.uri).searchParams.get("secret");
    return secret ? { ...e.data, secret } : null;
  } catch {
    return null;
  }
}

// Drawn here from the otpauth address, which carries the secret: never Auth's own image.
export const qrImage = (uri: string) =>
  `data:image/svg+xml;base64,${Buffer.from(renderSVG(uri)).toString("base64")}`;
