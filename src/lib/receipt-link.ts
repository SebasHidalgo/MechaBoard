import { crDay, hourKept } from "./acceptance";
import { dayWords } from "./calendar";
import { plateShown, whatsappLink } from "./customer-display";
import { crTime, timeShown } from "./time-of-day";

// The customer's link sent by WhatsApp (docs/f2.md, R10, F2-J): written here, sent by a person; nothing leaves on its own.

/** Greeting, shop, plate, the estimated date or when it comes (F2-J3), the code by email (F2-J4), then the link, to accept there when pending: under 500 characters with the longest names. */
export function receiptMessage(r: {
  shopName: string;
  plate: string;
  noPlate: boolean;
  estimatedAt: Date | null;
  pending: boolean;
  link: string;
}) {
  const vehicle = r.noPlate
    ? `su vehículo (sin placa, ${r.plate})`
    : `su vehículo placa ${plateShown(r.plate, false)}`;
  const estimate = r.estimatedAt
    ? `Fecha estimada: ${dayWords(crDay(r.estimatedAt))}, ${hourKept(timeShown(crTime(r.estimatedAt)))}.`
    : "La fecha estimada se la informamos después del diagnóstico.";
  const ask = r.pending
    ? "Revise lo anotado y las fotos, y acéptelo aquí:"
    : "Aquí está el comprobante, con lo anotado y las fotos:";
  return `Hola, le escribimos de ${r.shopName}. Recibimos ${vehicle}. ${estimate} El enlace le pide un código que le enviamos a su correo. ${ask} ${r.link}`;
}

/** The customer's chat with the message written, for a phone that offers WhatsApp (R1, F2-D2). */
export const receiptWhatsApp = (phone: string, message: string) =>
  `${whatsappLink(phone)}?text=${encodeURIComponent(message)}`;
