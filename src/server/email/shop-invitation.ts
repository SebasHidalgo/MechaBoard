import "server-only";
import { brand } from "@/lib/brand";
import { maskEmail } from "@/lib/email-mask";
import {
  button,
  esc,
  heading,
  lead,
  linkLine,
  longDay,
  mailPage,
  small,
  strongAddress,
} from "./layout";
import { sendMail } from "./send";

// The invitation to open a shop (R3), and the notice its admin gets for each one sent.

const operator = brand.controller.firstName;

type ShopInvitationMail = {
  to: string;
  // Null for an existing account's: it is for another shop, and the account already has its name.
  personName: string | null;
  shopName: string;
  link: string;
  expiresAt: Date;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0];

export function sendShopInvitationEmail(m: ShopInvitationMail) {
  const another = m.personName === null;
  const subject = another
    ? `${operator} le invita a abrir otro taller en ${brand.name}: ${m.shopName}`
    : `${operator} le invita a abrir ${m.shopName} en ${brand.name}`;
  const ends = longDay.format(m.expiresAt);
  const hello = another ? "Hola" : `Hola, ${firstName(m.personName!)}`;
  const said = another
    ? `${brand.controller.name} le invita a abrir otro taller en ${brand.name}, ${m.shopName}, aparte de lo que ya tiene. Con el botón entra con su cuenta de siempre, pone los datos del taller, y el taller queda a su nombre.`
    : `${brand.controller.name} le invita a usar ${brand.name} con su taller. Con el botón entra, pone sus datos y los del taller, y el taller queda a su nombre.`;
  const html = mailPage(
    subject,
    [
      heading(
        another
          ? `Abra otro taller en ${esc(brand.name)}`
          : `Abra ${esc(m.shopName)} en ${esc(brand.name)}`,
      ),
      lead(`${esc(hello)}: ${esc(said)}`),
      button(m.link, another ? "Abrir mi otro taller" : "Abrir mi taller"),
      lead(
        `Entre con este mismo correo, ${strongAddress(m.to)}: con otro, la invitación no sirve.`,
      ),
      linkLine(m.link),
      small([
        `La invitación sirve una sola vez y vence el ${esc(ends)}.`,
        `¿Dudas? Escríbale a ${esc(operator)} por WhatsApp al ${esc(brand.whatsapp.display)}.`,
        "Si no esperaba este correo, puede ignorarlo.",
      ]),
    ].join("\n                "),
  );
  const text = [
    another
      ? `${hello}: ${said}`
      : `${hello}: ${brand.controller.name} le invita a usar ${brand.name} con su taller ${m.shopName}.`,
    `Abra su taller con este enlace: ${m.link}`,
    `Entre con este mismo correo, ${m.to}: con otro, la invitación no sirve.`,
    `La invitación sirve una sola vez y vence el ${ends}.`,
    `¿Dudas? Escríbale a ${operator} por WhatsApp al ${brand.whatsapp.display}.`,
    "Si no esperaba este correo, puede ignorarlo.",
  ].join("\n\n");
  return sendMail(
    { to: m.to, subject, html, text },
    { event: "shop_invitation_emailed", link: m.link },
  );
}

type NoticeMail = {
  to: string;
  invitee: string;
  shopName: string;
  resent: boolean;
};

// To the admin's own address: if they did not send it, someone else is using their account.
export function sendShopInvitationNotice(m: NoticeMail) {
  const who = maskEmail(m.invitee);
  const subject = m.resent
    ? `Se mandó otra vez la invitación para abrir ${m.shopName}`
    : `Se mandó una invitación para abrir ${m.shopName}`;
  const said = `Desde su cuenta de Administración se mandó ${m.resent ? "otra vez la invitación" : "una invitación"} a ${who} para abrir ${m.shopName}.`;
  const warning =
    "Si no fue usted, anúlela en Administración → Invitaciones y cambie el acceso a su correo: alguien más podría estar usando su cuenta.";
  const html = mailPage(
    subject,
    [heading(esc(subject)), lead(esc(said)), small([esc(warning)])].join(
      "\n                ",
    ),
  );
  return sendMail(
    { to: m.to, subject, html, text: [said, warning].join("\n\n") },
    { event: "shop_invitation_notice" },
  );
}
