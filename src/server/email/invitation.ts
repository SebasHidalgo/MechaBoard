import { appendFileSync } from "node:fs";
import { Resend } from "resend";
import { brand } from "@/lib/brand";
import { color } from "@/lib/tokens";

// The invitation email: Spanish, "usted", the look of the sign-in code email. Sent with the app's
// Resend key from APP_EMAIL_FROM, the one sender of every email the app sends. Under PILOT_FAKE
// (e2e) nothing leaves the machine: the send is written to PILOT_FAKE_LOG instead.

type InvitationMail = {
  to: string;
  shopName: string;
  roleLabel: string;
  inviterName: string;
  link: string;
  expiresAt: Date;
};

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

const day = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "long",
  timeZone: "America/Costa_Rica",
});

function invitationSubject(m: InvitationMail) {
  return `${m.inviterName} le invita a ${m.shopName} en ${brand.name}`;
}

function invitationHtml(m: InvitationMail) {
  const shop = esc(m.shopName);
  const who = esc(m.inviterName);
  const role = esc(m.roleLabel);
  const link = esc(m.link);
  const font = "font-family: Arial, Helvetica, sans-serif;";
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${esc(invitationSubject(m))}</title>
  </head>
  <body style="margin: 0; padding: 0; background: ${color.surface}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: ${color.surface}">
      <tr>
        <td align="center" style="padding: 24px 12px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background: ${color.surfaceRaised}; border: 2px solid ${color.ink}; border-radius: 10px">
            <tr>
              <td style="height: 12px; background: ${color.accent}; border-bottom: 2px solid ${color.ink}; border-radius: 8px 8px 0 0; font-size: 0; line-height: 0">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding: 28px 28px 8px; ${font} color: ${color.ink}">
                <p style="margin: 0 0 20px; font-size: 22px; font-weight: 900; letter-spacing: -0.5px">${esc(brand.name)}</p>
                <h1 style="margin: 0 0 8px; font-size: 24px; line-height: 1.2; font-weight: 800">${who} le invita a ${shop}</h1>
                <p style="margin: 0 0 20px; font-size: 16px; line-height: 1.5; color: ${color.inkMuted}">
                  Entraría al taller con el rol de <b style="color: ${color.ink}">${role}</b>. Acepte con el botón, con la cuenta de este mismo correo.
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 0 0 20px">
                  <tr>
                    <td style="background: ${color.accent}; border: 2px solid ${color.ink}; border-radius: 4px">
                      <a href="${link}" style="display: inline-block; padding: 14px 22px; ${font} font-size: 17px; font-weight: 700; color: ${color.ink}; text-decoration: none">Aceptar la invitación</a>
                    </td>
                  </tr>
                </table>
                <p style="margin: 0 0 6px; font-size: 14px; line-height: 1.5; color: ${color.inkMuted}">Si el botón no abre, copie este enlace:</p>
                <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; word-break: break-all"><a href="${link}" style="color: ${color.ink}">${link}</a></p>
                <p style="margin: 0 0 6px; font-size: 14px; line-height: 1.5; color: ${color.inkMuted}">La invitación vence el ${esc(day.format(m.expiresAt))}.</p>
                <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.5; color: ${color.inkMuted}">Si no esperaba este correo, puede ignorarlo.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function invitationText(m: InvitationMail) {
  return [
    `${m.inviterName} le invita a ${m.shopName} en ${brand.name}, con el rol de ${m.roleLabel}.`,
    `Acepte con este enlace, con la cuenta de este mismo correo: ${m.link}`,
    `La invitación vence el ${day.format(m.expiresAt)}.`,
    "Si no esperaba este correo, puede ignorarlo.",
  ].join("\n\n");
}

const emailSender = () =>
  `${brand.name} <${process.env.APP_EMAIL_FROM || "onboarding@resend.dev"}>`;

const fakeBoundary = () =>
  process.env.PILOT_FAKE === "1" && process.env.VERCEL_ENV !== "production";

class EmailSendError extends Error {
  name = "EmailSendError";
}

// Sends it, or logs it under the e2e fakes. Throws EmailSendError when Resend refuses.
export async function sendInvitationEmail(m: InvitationMail) {
  if (fakeBoundary()) {
    // The e2e's way to see a send fail: an address starting "no-llega".
    if (m.to.startsWith("no-llega"))
      throw new EmailSendError("fake send refused");
    const file = process.env.PILOT_FAKE_LOG;
    if (file)
      appendFileSync(
        file,
        `${JSON.stringify({ event: "invitation_emailed", to: m.to, link: m.link })}\n`,
      );
    return;
  }
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new EmailSendError("RESEND_API_KEY is not set");
  const { data, error } = await new Resend(key).emails.send({
    from: emailSender(),
    to: m.to,
    subject: invitationSubject(m),
    html: invitationHtml(m),
    text: invitationText(m),
  });
  if (error) throw new EmailSendError(error.message);
  return { id: data?.id ?? null, html: invitationHtml(m) };
}
