import "server-only";
import { brand } from "@/lib/brand";
import { color } from "@/lib/tokens";
import { esc, heading, lead, mailPage, small } from "./layout";
import { sendMail, sendToTestMailbox } from "./send";

// The code a customer's link asks for (docs/f2.md, R10, F2-J4): in the body only, never the subject; no link.

/** How long a code works, as the database's link_codes holds it. @internal */
export const CODE_MINUTES = 10;

export function sendLinkCodeEmail(m: {
  to: string;
  shopName: string;
  code: string;
}) {
  const subject = `Su código para ver la recepción en ${m.shopName}`;
  const lines = [
    `Vence en ${CODE_MINUTES} minutos y sirve una sola vez.`,
    "Nadie puede ver la recepción sin este código. Si usted no lo pidió, ignore este correo.",
  ];
  const html = mailPage(
    subject,
    [
      heading("Su código"),
      lead(
        `${esc(m.shopName)} le muestra la recepción de su vehículo después de este código. Escríbalo en la página donde lo pidió.`,
      ),
      `<p style="margin: 0 0 20px; padding: 16px 12px; background: ${color.ink}; color: ${color.accent}; border-radius: 8px; text-align: center; font-family: &quot;Courier New&quot;, Courier, monospace; font-size: 36px; font-weight: 700; letter-spacing: 10px">${esc(m.code)}</p>`,
      small(lines.map(esc)),
    ].join("\n                "),
  );
  const text = [
    `${m.shopName} le muestra la recepción de su vehículo después de este código. Escríbalo en la página donde lo pidió.`,
    `Su código: ${m.code}`,
    ...lines,
  ].join("\n\n");
  const mail = {
    to: m.to,
    subject,
    html,
    text,
    fromName: `${m.shopName} vía ${brand.name}`,
  };
  // Only Vercel sends to a real address; anywhere else the local stack's test mailbox, or nothing.
  return process.env.VERCEL_ENV
    ? sendMail(mail, { event: "link_code_emailed" })
    : sendToTestMailbox(mail);
}
