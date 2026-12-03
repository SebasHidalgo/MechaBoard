import "server-only";
import { brand } from "@/lib/brand";
import {
  button,
  esc,
  heading,
  lead,
  linkLine,
  longDay,
  mailPage,
  small,
  strong,
} from "./layout";
import { sendMail } from "./send";

// The invitation email, in the look of the sign-in code email.

type InvitationMail = {
  to: string;
  shopName: string;
  roleLabel: string;
  inviterName: string;
  link: string;
  expiresAt: Date;
};

function invitationSubject(m: InvitationMail) {
  return `${m.inviterName} le invita a ${m.shopName} en ${brand.name}`;
}

function invitationHtml(m: InvitationMail) {
  return mailPage(
    invitationSubject(m),
    [
      heading(`${esc(m.inviterName)} le invita a ${esc(m.shopName)}`),
      lead(
        `Entraría al taller con el rol de ${strong(m.roleLabel)}. Acepte con el botón, con la cuenta de este mismo correo.`,
      ),
      button(m.link, "Aceptar la invitación"),
      linkLine(m.link),
      small([
        `La invitación vence el ${esc(longDay.format(m.expiresAt))}.`,
        "Si no esperaba este correo, puede ignorarlo.",
      ]),
    ].join("\n                "),
  );
}

function invitationText(m: InvitationMail) {
  return [
    `${m.inviterName} le invita a ${m.shopName} en ${brand.name}, con el rol de ${m.roleLabel}.`,
    `Acepte con este enlace, con la cuenta de este mismo correo: ${m.link}`,
    `La invitación vence el ${longDay.format(m.expiresAt)}.`,
    "Si no esperaba este correo, puede ignorarlo.",
  ].join("\n\n");
}

export const sendInvitationEmail = (m: InvitationMail) =>
  sendMail(
    {
      to: m.to,
      subject: invitationSubject(m),
      html: invitationHtml(m),
      text: invitationText(m),
    },
    { event: "invitation_emailed", link: m.link },
  );
