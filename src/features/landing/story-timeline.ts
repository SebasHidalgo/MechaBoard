// C's staging of the brake story: chapter titles, look, board steps and the customer's messages.
import { material } from "@/lib/tokens";
import {
  defaultTimeline,
  easeInOut,
  span,
  type StoryLook,
  type Timeline,
} from "@/features/brake-story";
import {
  colones,
  order,
  payment,
  quote,
  reminders,
  totals,
} from "@/lib/sample";

export const t = totals(quote);
// Quoted before approval: every line.
export const full = totals(quote.map((q) => ({ ...q, checked: true })));
export const km = reminders.nextServiceKm.toLocaleString("es-CR");

export const TITLES: Record<string, string> = {
  llega: "Recibido",
  diagnostico: "Diagnóstico",
  cotizacion: "Cotización",
  reparacion: "En reparación",
  entrega: "Entrega",
  vuelve: "Vuelve",
};

export const timeline: Timeline = {
  ...defaultTimeline,
  chapters: defaultTimeline.chapters.map((c) => ({
    ...c,
    title: TITLES[c.id] ?? c.title,
  })),
};

export const look: StoryLook = {
  light: "day",
  glowColor: material.glow,
  glowStrength: 2,
  highlightColor: material.highlight,
  highlightStrength: 0.6,
  exposure: 1.05,
  envIntensity: 1.1,
  keyLight: 1.5,
  drift: 0.4,
};

// Board column travelled by OT-0142: one step per chapter, "Listo" mid-repair.
const STEPS = [0.15, 0.33, 0.52, 0.646];
export const boardPos = (p: number) =>
  STEPS.reduce((s, b) => s + easeInOut(span(p, b - 0.012, b + 0.018)), 0);

export const WORDS = [
  { w: "Recibido", a: 0, b: 0.15 },
  { w: "Diagnóstico", a: 0.15, b: 0.33 },
  { w: "Cotización", a: 0.33, b: 0.52 },
  { w: "Reparación", a: 0.52, b: 0.7 },
  { w: "Entrega", a: 0.7, b: 0.86 },
  { w: "Vuelve", a: 0.86, b: 1 },
];

export type Msg = {
  at: number;
  me?: boolean;
  time: string;
  text: string;
  photo?: boolean;
  quote?: boolean;
};
export const MSGS: Msg[] = [
  {
    at: -0.02,
    time: "07:44",
    text: `Hola, ${order.customerFirst}. Recibimos su ${order.vehicle} con ${order.km}. Le dejamos las ${order.photos} fotos de ingreso.`,
  },
  {
    // Each message lands as the owner's card shows the same step.
    at: 0.19,
    time: "08:05",
    text: "Revisamos los frenos: pastillas delanteras al 10 % y discos rayados.",
    photo: true,
  },
  {
    at: 0.39,
    time: "08:20",
    text: `Su cotización: ${quote.length} trabajos, ${colones(full.total)} con IVA. Apruebe solo los que quiera aquí.`,
    quote: true,
  },
  {
    at: 0.475,
    me: true,
    time: "08:31",
    text: `Aprobé ${t.count} de ${quote.length}. El alineado lo dejo para otro día.`,
  },
  {
    at: 0.655,
    time: "15:40",
    text: `Su Hilux está lista. Puede pasar a partir de las 3:40 p. m.`,
  },
  {
    at: 0.785,
    time: "16:06",
    text: `Recibimos su SINPE Móvil por ${colones(payment.amount)}. Ref. ${payment.reference}. Gracias.`,
  },
  {
    at: 0.9,
    time: "16:07",
    text: `Le avisamos antes del próximo servicio (${km} km o ${reminders.nextServiceMonth}) y de su revisión técnica en ${reminders.inspectionMonth}.`,
  },
];

// Payment confirmed by the shop: the order closes on the board.
export const PAID = 0.785;
