import { crDay } from "./acceptance";
import { dayLong } from "./calendar";
import { roleName } from "@/shared/roles";

// What erasing a customer takes and leaves (docs/f2.md, R16, F2-K), in words: its page and its dialog say the same, from the database's counts.

type Counts = {
  vehicles: number;
  drafts: number;
  // Links that open today: they stop, their record stays.
  links: number;
  waiting: number;
  received: number;
  kept: number;
  keptUntil: Date | null;
};

const of = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const SEEN_BY = `el ${roleName("owner")} y ${roleName("admin")}`;

/** The three lists of the page: what goes at once, what is kept apart, and what stays with no name. */
export function erasureLines(c: Counts) {
  const old = c.received - c.kept;
  const goes = [
    "Su nombre, teléfono, correo, identificación, persona de contacto y notas.",
    ...(c.received || c.drafts
      ? ["Quién trajo el vehículo en cada recepción."]
      : []),
    ...(c.drafts
      ? [
          `${of(c.drafts, "recepción en curso, que se descarta", "recepciones en curso, que se descartan")} con sus fotos.`,
        ]
      : []),
    ...(old
      ? [
          `Lo que reportó, las notas y las fotos de ${of(old, "recepción", "recepciones")} de hace más de 12 meses.`,
          `Quién se llevó el vehículo y los motivos ${old === 1 ? "de su orden" : "de sus órdenes"}.`,
        ]
      : []),
  ];
  const kept =
    c.kept && c.keptUntil
      ? [
          `Lo que reportó, las notas, quién aceptó, su correo y las fotos de ${of(c.kept, "recepción", "recepciones")}.`,
          `Quién se llevó el vehículo y los motivos ${c.kept === 1 ? "de su orden" : "de sus órdenes"} de trabajo.`,
          `Solo lo ven ${SEEN_BY}.`,
          `${c.kept === 1 ? "Se borra 12 meses después de recibida:" : "Cada una se borra 12 meses después de recibida; la última,"} el ${dayLong(crDay(c.keptUntil))}.`,
        ]
      : [];
  const cars =
    c.vehicles > 0 &&
    (c.vehicles === 1 ? "Su vehículo" : `Sus ${c.vehicles} vehículos`);
  const visits = c.received > 0 && of(c.received, "recepción", "recepciones");
  const stays = [
    visits
      ? `${[cars, visits].filter(Boolean).join(" y ")}, como «Cliente borrado»: el número, los daños, el kilometraje y el texto que se le mostró.`
      : cars
        ? `${cars}, como «Cliente borrado».`
        : "En su lugar, un «Cliente borrado» sin ningún dato.",
    ...(c.received
      ? [
          "Se encuentran por la placa, y cada recepción por su número en el historial del vehículo.",
        ]
      : []),
    ...(c.links
      ? [
          c.links === 1
            ? "El enlace que se le envió deja de abrir."
            : `Los ${c.links} enlaces que se le enviaron dejan de abrir.`,
        ]
      : []),
    ...(c.waiting
      ? [
          `${of(c.waiting, "recepción espera", "recepciones esperan")} que el cliente acepte: ya no se podrá${c.waiting === 1 ? "" : "n"} aceptar.`,
        ]
      : []),
    "En Equipo, el Historial guarda que usted lo borró y cuándo, sin ningún dato del cliente.",
  ];
  return { goes, kept, stays };
}

/** The dialog's one sentence about what stays. */
export const erasureStays = (c: Counts) =>
  c.kept && c.keptUntil
    ? `Sus recepciones quedan sin nombre; su respaldo lo ven solo ${SEEN_BY}, hasta el ${dayLong(crDay(c.keptUntil))}.`
    : c.received
      ? "Sus recepciones quedan sin nombre."
      : "No tiene recepciones.";
