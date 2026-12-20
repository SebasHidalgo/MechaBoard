import { crDay, hourKept } from "./acceptance";
import { dayWords } from "./calendar";
import { plateShown, whatsappLink } from "./customer-display";
import { crTime, timeShown } from "./time-of-day";

// The customer's link sent by WhatsApp (docs/f2.md, R10, F2-J): written here, sent by a person; nothing leaves on its own.

/** Greeting, shop, plate, promised day and hour, then the link: under 500 characters with the longest names. */
export function receiptMessage(r: {
  shopName: string;
  plate: string;
  noPlate: boolean;
  promisedAt: Date;
  link: string;
}) {
  const vehicle = r.noPlate
    ? `su vehículo (sin placa, ${r.plate})`
    : `su vehículo placa ${plateShown(r.plate, false)}`;
  const promised = `${dayWords(crDay(r.promisedAt))}, ${hourKept(timeShown(crTime(r.promisedAt)))}`;
  return `Hola, le escribimos de ${r.shopName}. Recibimos ${vehicle} y se lo tenemos para el ${promised}. Aquí está el comprobante, con lo anotado y las fotos: ${r.link}`;
}

/** The customer's chat with the message written, for a phone that offers WhatsApp (R1, F2-D2). */
export const receiptWhatsApp = (phone: string, message: string) =>
  `${whatsappLink(phone)}?text=${encodeURIComponent(message)}`;
