import { formatWholeColones } from "@/lib/money";

// All demo data. Nothing real: plates carry Ñ, which the Registro Nacional never issues.

export const shop = {
  name: "Taller El Pistón",
  place: "Desamparados, San José",
  // Phone numbers are always masked.
  phone: "2••• ••18",
};

export const order = {
  id: "OT-0142",
  customer: "Carlos M.",
  customerFirst: "Carlos",
  vehicle: "Toyota Hilux 2015",
  plate: "BÑT-482",
  km: "128 450 km",
  kmValue: 128450,
  photos: 6,
  finding: "Pastillas delanteras al 10 % y discos rayados. Chilla al frenar.",
};

type Urgency = "urgente" | "pronto" | "puede esperar";

export type QuoteItem = {
  id: string;
  label: string;
  price: number;
  urgency: Urgency;
  checked: boolean;
  part?: "pads" | "rotor";
};

export const quote: QuoteItem[] = [
  {
    id: "pads",
    label: "Pastillas de freno delanteras",
    price: 38500,
    urgency: "urgente",
    checked: true,
    part: "pads",
  },
  {
    id: "rotor",
    label: "Rectificar discos delanteros",
    price: 22000,
    urgency: "urgente",
    checked: true,
    part: "rotor",
  },
  {
    id: "oil",
    label: "Cambio de aceite y filtro",
    price: 31900,
    urgency: "pronto",
    checked: true,
  },
  {
    id: "align",
    label: "Alineado y balanceo",
    price: 18000,
    urgency: "puede esperar",
    checked: false,
  },
];

export const IVA = 0.13;

export function totals(items: QuoteItem[]) {
  const chosen = items.filter((i) => i.checked);
  const subtotal = chosen.reduce((s, i) => s + i.price, 0);
  const iva = chosen.reduce((s, i) => s + Math.round(i.price * IVA), 0);
  return { count: chosen.length, subtotal, iva, total: subtotal + iva };
}

// Sample prices are whole colones; count-up animations pass fractions.
export function colones(n: number) {
  return formatWholeColones(Math.round(n));
}

// Order states, as the app names them (ORDER_STATE_META); "Cotización" is only a story chapter.
export type Stage =
  | "Recibido"
  | "Diagnóstico"
  | "Esperando aprobación"
  | "En reparación"
  | "Listo";

export const stages: Stage[] = [
  "Recibido",
  "Diagnóstico",
  "Esperando aprobación",
  "En reparación",
  "Listo",
];

export type BoardRow = {
  plate: string;
  vehicle: string;
  customer: string;
  status: Stage;
  detail: string;
  since: string;
  late?: boolean;
};

export const board: BoardRow[] = [
  {
    plate: "BÑT-482",
    vehicle: "Toyota Hilux 2015",
    customer: "Carlos M.",
    status: "En reparación",
    detail: "Aprobó 3 de 4 trabajos",
    since: "07:42",
  },
  {
    plate: "MÑK-901",
    vehicle: "Hyundai Tucson 2019",
    customer: "Ana R.",
    status: "En reparación",
    detail: "Suspensión delantera",
    since: "08:15",
  },
  {
    plate: "ÑRV-219",
    vehicle: "Suzuki Vitara 2008",
    customer: "Jorge S.",
    status: "Diagnóstico",
    detail: "Falla intermitente al arrancar",
    since: "ayer",
    late: true,
  },
  {
    plate: "BHÑ-337",
    vehicle: "Nissan Frontier 2017",
    customer: "Laura V.",
    status: "Listo",
    detail: "Aviso enviado por WhatsApp 11:05",
    since: "07:10",
  },
];

// Invented sample values for the payment and the reminders.
export const payment = {
  method: "SINPE Móvil",
  reference: "2026112300418722",
  amount: 104412,
  at: "16:05",
};

export const reminders = {
  nextServiceKm: 133450,
  nextServiceMonth: "marzo 2027",
  // Revisión técnica calendar: last plate digit 2 → February.
  inspectionMonth: "febrero",
  plateDigit: "2",
};

export const plans = [
  { id: "arranque", name: "Arranque", price: 14900 },
  { id: "taller", name: "Taller", price: 27900 },
  { id: "plus", name: "Taller Plus", price: 44900 },
] as const;
