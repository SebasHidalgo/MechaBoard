import type { OrderState } from "@/lib/tokens";

// F3's prototype: fictional data of «Taller Ñandú», on a fixed morning so every page agrees.
export const BASE = "/prototipo/f3";
export const SHOP = "Taller Ñandú";
export const DEVICE = "Tableta del taller";

const at = (day: number, time: string) =>
  new Date(`2027-01-${String(day).padStart(2, "0")}T${time}:00-06:00`);
export const NOW = at(14, "10:20");
export const TODAY = "2027-01-14";

export type Role = "dueno" | "administracion" | "recepcion" | "mecanico";
export type Person = {
  id: string;
  name: string;
  role: Role;
  roleLabel: string;
  // Without an account: only a name and a PIN on the shop's device (R17).
  pinOnly?: boolean;
};

export const people: Person[] = [
  { id: "yadira", name: "Yadira Muñoz", role: "dueno", roleLabel: "Dueña" },
  {
    id: "inaki",
    name: "Iñaki Peña",
    role: "administracion",
    roleLabel: "Administrador",
  },
  {
    id: "nuria",
    name: "Nuria Zúñiga",
    role: "recepcion",
    roleLabel: "Recepción",
  },
  { id: "tono", name: "Toño Ibáñez", role: "mecanico", roleLabel: "Mecánico" },
  { id: "memo", name: "Memo Araya", role: "mecanico", roleLabel: "Mecánico" },
  {
    id: "kike",
    name: "Kike Solano",
    role: "mecanico",
    roleLabel: "Mecánico",
    pinOnly: true,
  },
];
export const person = (id: string | null) =>
  people.find((p) => p.id === id) ?? null;
export const firstName = (id: string | null) =>
  person(id)?.name.split(" ")[0] ?? null;

export const URGENCY = {
  urgente: "Urgente",
  pronto: "Pronto",
  esperar: "Puede esperar",
} as const;
export type Urgency = keyof typeof URGENCY;

export type Job = {
  id: string;
  found: string;
  work: string;
  parts: string[];
  urgency: Urgency;
  photos: number;
  // The customer's answer to it: none yet, yes or no (R5).
  approved?: boolean;
  doneBy?: string;
  doneAt?: Date;
};

export const PAUSES = {
  repuesto: "Falta un repuesto",
  cliente: "Falta que el cliente decida algo",
  otro: "Otro motivo",
} as const;
export type Pause = {
  reason: keyof typeof PAUSES;
  note: string;
  since: Date;
};

export const WAYS = {
  whatsapp: "WhatsApp",
  llamada: "Llamada",
  persona: "En persona",
} as const;
export type Way = keyof typeof WAYS;

export type Line = {
  at: Date;
  by: string;
  text: string;
  device?: boolean;
};

export type Order = {
  n: number;
  plate: string;
  vehicle: string;
  customer: string;
  reported: string;
  state: OrderState;
  // When it entered each state it has been in: its whole path (R22).
  path: Partial<Record<OrderState, Date>>;
  promised: Date | null;
  mechanic: string | null;
  jobs: Job[];
  note: string;
  pause: Pause | null;
  // Received for the customer to accept through the link, not yet (F2-J3).
  unaccepted?: boolean;
  unrepaired?: boolean;
  approval: { who: string; way: Way; at: Date } | null;
  history: Line[];
};

const received = (day: number, time: string, by = "nuria"): Line => ({
  at: at(day, time),
  by,
  text: "Recibió el vehículo. La orden nació sola.",
});

export const seed: Order[] = [
  {
    n: 139,
    plate: "CÑL-118",
    vehicle: "Toyota Corolla 2011",
    customer: "Jorge Solís",
    reported: "Se calienta en las cuestas y bota agua.",
    state: "reparacion",
    path: {
      recibido: at(11, "08:10"),
      diagnostico: at(11, "09:00"),
      aprobacion: at(11, "11:30"),
      reparacion: at(12, "07:45"),
    },
    promised: at(13, "17:00"),
    mechanic: "kike",
    jobs: [
      {
        id: "a",
        found: "El radiador gotea por la base y el tapón no aguanta presión.",
        work: "Cambiar el radiador y el tapón",
        parts: ["1 radiador", "1 tapón de radiador", "2 galones de coolant"],
        urgency: "urgente",
        photos: 2,
        approved: true,
      },
    ],
    note: "Revisar el electroventilador cuando esté montado.",
    pause: {
      reason: "repuesto",
      note: "El radiador llega mañana en la mañana.",
      since: at(13, "14:20"),
    },
    approval: {
      who: "Jorge Solís",
      way: "llamada",
      at: at(12, "07:40"),
    },
    history: [
      {
        at: at(13, "14:20"),
        by: "kike",
        text: "La detuvo: falta un repuesto. El radiador llega mañana en la mañana.",
        device: true,
      },
      {
        at: at(12, "07:40"),
        by: "nuria",
        text: "Registró la aprobación de Jorge Solís, por llamada: 1 de 1 trabajo.",
      },
      {
        at: at(11, "11:30"),
        by: "kike",
        text: "Terminó el diagnóstico: 1 trabajo, para el miércoles 13 a las 5:00 p. m.",
        device: true,
      },
      { at: at(11, "08:55"), by: "inaki", text: "Se la asignó a Kike Solano." },
      received(11, "08:10"),
    ],
  },
  {
    n: 140,
    plate: "FÑC-412",
    vehicle: "Mitsubishi L200 2013",
    customer: "Fincas Ñuñez S.A.",
    reported: "Cambio de aceite y revisión de frenos.",
    state: "listo",
    path: {
      recibido: at(13, "07:20"),
      diagnostico: at(13, "07:50"),
      reparacion: at(13, "08:30"),
      listo: at(13, "15:40"),
    },
    promised: at(13, "16:00"),
    mechanic: "tono",
    jobs: [
      {
        id: "a",
        found: "Aceite negro, 11 000 km desde el último cambio.",
        work: "Cambio de aceite y filtro",
        parts: ["7 litros de aceite 15W-40", "1 filtro de aceite"],
        urgency: "pronto",
        photos: 0,
        approved: true,
        doneBy: "tono",
        doneAt: at(13, "10:10"),
      },
      {
        id: "b",
        found: "Fibras traseras al 20 %.",
        work: "Cambiar las fibras traseras",
        parts: ["1 juego de fibras"],
        urgency: "pronto",
        photos: 1,
        approved: true,
        doneBy: "tono",
        doneAt: at(13, "15:35"),
      },
    ],
    note: "",
    pause: null,
    approval: { who: "Fincas Ñuñez S.A.", way: "persona", at: at(13, "08:30") },
    history: [
      { at: at(13, "15:42"), by: "nuria", text: "Preparó el aviso de listo." },
      {
        at: at(13, "15:40"),
        by: "tono",
        text: "La marcó lista.",
        device: true,
      },
      received(13, "07:20"),
    ],
  },
  {
    n: 141,
    plate: "JÑP-260",
    vehicle: "Honda CR-V 2014",
    customer: "Marielos Ureña",
    reported: "Suena algo adelante cuando pasa un hueco.",
    state: "aprobacion",
    path: {
      recibido: at(12, "09:15"),
      diagnostico: at(12, "10:40"),
      aprobacion: at(12, "14:05"),
    },
    promised: at(15, "16:00"),
    mechanic: "memo",
    jobs: [
      {
        id: "a",
        found: "Las dos rótulas inferiores tienen juego.",
        work: "Cambiar las rótulas inferiores",
        parts: ["2 rótulas inferiores"],
        urgency: "urgente",
        photos: 2,
      },
      {
        id: "b",
        found: "El hule de la barra estabilizadora está vencido.",
        work: "Cambiar los hules de la barra",
        parts: ["2 hules de barra estabilizadora"],
        urgency: "pronto",
        photos: 1,
      },
      {
        id: "c",
        found: "Las llantas gastan más por dentro.",
        work: "Alineado",
        parts: [],
        urgency: "esperar",
        photos: 0,
      },
    ],
    note: "Pidió que la llamen después de las 4.",
    pause: null,
    approval: null,
    history: [
      {
        at: at(12, "14:05"),
        by: "memo",
        text: "Terminó el diagnóstico: 3 trabajos, para el viernes 15 a las 4:00 p. m.",
      },
      { at: at(12, "10:40"), by: "memo", text: "Empezó el diagnóstico." },
      { at: at(12, "09:30"), by: "inaki", text: "Se la asignó a Memo Araya." },
      received(12, "09:15"),
    ],
  },
  {
    n: 142,
    plate: "BÑT-482",
    vehicle: "Toyota Hilux 2015",
    customer: "Carlos Marín",
    reported: "Chilla al frenar y el pedal se siente bajo.",
    state: "reparacion",
    path: {
      recibido: at(13, "07:42"),
      diagnostico: at(13, "08:20"),
      aprobacion: at(13, "09:35"),
      reparacion: at(13, "11:10"),
    },
    promised: at(14, "16:00"),
    mechanic: "tono",
    jobs: [
      {
        id: "a",
        found: "Pastillas delanteras al 10 %.",
        work: "Cambiar las pastillas delanteras",
        parts: ["1 juego de pastillas delanteras"],
        urgency: "urgente",
        photos: 2,
        approved: true,
        doneBy: "tono",
        doneAt: at(14, "09:10"),
      },
      {
        id: "b",
        found: "Discos delanteros rayados, todavía con medida.",
        work: "Rectificar los discos delanteros",
        parts: [],
        urgency: "urgente",
        photos: 1,
        approved: true,
      },
      {
        id: "c",
        found: "Aceite con 9 000 km.",
        work: "Cambio de aceite y filtro",
        parts: ["7 litros de aceite 15W-40", "1 filtro de aceite"],
        urgency: "pronto",
        photos: 0,
        approved: true,
      },
      {
        id: "d",
        found: "El volante tira un poco a la derecha.",
        work: "Alineado y balanceo",
        parts: [],
        urgency: "esperar",
        photos: 0,
        approved: false,
      },
    ],
    note: "El tornillo del cáliper izquierdo venía flojo.",
    pause: null,
    approval: { who: "Carlos Marín", way: "whatsapp", at: at(13, "11:10") },
    history: [
      {
        at: at(14, "09:10"),
        by: "tono",
        text: "Marcó hecho: Cambiar las pastillas delanteras.",
        device: true,
      },
      {
        at: at(13, "11:10"),
        by: "nuria",
        text: "Registró la aprobación de Carlos Marín, por WhatsApp: 3 de 4 trabajos.",
      },
      {
        at: at(13, "09:35"),
        by: "tono",
        text: "Terminó el diagnóstico: 4 trabajos, para el jueves 14 a las 4:00 p. m.",
        device: true,
      },
      {
        at: at(13, "08:20"),
        by: "tono",
        text: "Tomó la orden y empezó el diagnóstico.",
        device: true,
      },
      received(13, "07:42"),
    ],
  },
  {
    n: 143,
    plate: "MÑK-901",
    vehicle: "Hyundai Tucson 2019",
    customer: "Ana Rojas",
    reported: "Prende la luz del motor y a veces tiembla en frío.",
    state: "aprobacion",
    path: {
      recibido: at(13, "08:15"),
      diagnostico: at(13, "09:40"),
      aprobacion: at(13, "15:10"),
    },
    promised: at(15, "11:00"),
    mechanic: "tono",
    jobs: [
      {
        id: "a",
        found: "La bobina del cilindro 3 falla y la candela está abierta.",
        work: "Cambiar la bobina y las cuatro candelas",
        parts: ["1 bobina", "4 candelas de iridio"],
        urgency: "urgente",
        photos: 1,
      },
      {
        id: "b",
        found: "El filtro de aire está tapado.",
        work: "Cambiar el filtro de aire",
        parts: ["1 filtro de aire"],
        urgency: "pronto",
        photos: 1,
      },
    ],
    note: "",
    pause: null,
    approval: null,
    history: [
      {
        at: at(13, "15:10"),
        by: "tono",
        text: "Terminó el diagnóstico: 2 trabajos, para el viernes 15 a las 11:00 a. m.",
        device: true,
      },
      {
        at: at(13, "09:40"),
        by: "tono",
        text: "Empezó el diagnóstico.",
        device: true,
      },
      { at: at(13, "08:30"), by: "inaki", text: "Se la asignó a Toño Ibáñez." },
      received(13, "08:15"),
    ],
  },
  {
    n: 144,
    plate: "ÑRV-219",
    vehicle: "Suzuki Vitara 2008",
    customer: "Jorge Segura",
    reported: "A veces no arranca, sobre todo en la mañana.",
    state: "diagnostico",
    path: { recibido: at(13, "14:30"), diagnostico: at(14, "08:05") },
    promised: null,
    mechanic: "tono",
    jobs: [
      {
        id: "a",
        found: "La batería cae a 9 voltios al dar arranque.",
        work: "Cambiar la batería",
        parts: ["1 batería"],
        urgency: "urgente",
        photos: 1,
      },
    ],
    note: "Falta medir el alternador.",
    pause: null,
    approval: null,
    history: [
      {
        at: at(14, "08:05"),
        by: "tono",
        text: "Empezó el diagnóstico.",
        device: true,
      },
      { at: at(13, "16:50"), by: "inaki", text: "Se la asignó a Toño Ibáñez." },
      received(13, "14:30"),
    ],
  },
  {
    n: 145,
    plate: "BHÑ-337",
    vehicle: "Nissan Frontier 2017",
    customer: "Laura Vindas",
    reported: "Ruido al doblar y vibra a más de 80.",
    state: "listo",
    path: {
      recibido: at(12, "07:10"),
      diagnostico: at(12, "08:00"),
      aprobacion: at(12, "10:00"),
      reparacion: at(12, "13:00"),
      listo: at(14, "09:05"),
    },
    promised: at(14, "12:00"),
    mechanic: "memo",
    jobs: [
      {
        id: "a",
        found: "La punta de eje derecha truena al doblar.",
        work: "Cambiar la punta de eje derecha",
        parts: ["1 punta de eje"],
        urgency: "urgente",
        photos: 1,
        approved: true,
        doneBy: "memo",
        doneAt: at(14, "09:00"),
      },
    ],
    note: "",
    pause: null,
    approval: { who: "Laura Vindas", way: "llamada", at: at(12, "13:00") },
    history: [
      { at: at(14, "09:05"), by: "memo", text: "La marcó lista." },
      {
        at: at(12, "13:00"),
        by: "nuria",
        text: "Registró la aprobación de Laura Vindas, por llamada: 1 de 1 trabajo.",
      },
      received(12, "07:10"),
    ],
  },
  {
    n: 146,
    plate: "BÑR-604",
    vehicle: "Kia Rio 2016",
    customer: "Paola Núñez",
    reported: "Mantenimiento de los 60 000 km.",
    state: "recibido",
    path: { recibido: at(14, "08:05") },
    promised: null,
    mechanic: null,
    jobs: [],
    note: "",
    pause: null,
    approval: null,
    history: [received(14, "08:05")],
  },
  {
    n: 147,
    plate: "DÑG-755",
    vehicle: "Isuzu D-Max 2020",
    customer: "Transportes Peñas Blancas S.A.",
    reported: "Pierde fuerza en subida y bota humo negro.",
    state: "recibido",
    path: { recibido: at(14, "09:40") },
    promised: null,
    mechanic: null,
    jobs: [],
    note: "",
    pause: null,
    unaccepted: true,
    approval: null,
    history: [received(14, "09:40")],
  },
];

export const otNumber = (n: number) => `OT-${String(n).padStart(4, "0")}`;

// Costa Rica keeps one offset all year: its clock is UTC's six hours before.
const cr = (d: Date) => new Date(d.getTime() - 6 * 3_600_000);
const DAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
const dayIndex = (d: Date) => Math.floor(cr(d).getTime() / 86_400_000);
export const isoDay = (d: Date) => cr(d).toISOString().slice(0, 10);
export const isoTime = (d: Date) => cr(d).toISOString().slice(11, 16);
export const fromFields = (day: string, time: string) =>
  new Date(`${day}T${time}:00-06:00`);

export function clock(d: Date) {
  const t = cr(d);
  const h = t.getUTCHours();
  const m = String(t.getUTCMinutes()).padStart(2, "0");
  return `${h % 12 || 12}:${m} ${h < 12 ? "a. m." : "p. m."}`;
}
/** «hoy, 4:00 p. m.», «ayer, …», «viernes 15, …». */
export function when(d: Date) {
  const off = dayIndex(d) - dayIndex(NOW);
  const day =
    off === 0
      ? "hoy"
      : off === 1
        ? "mañana"
        : off === -1
          ? "ayer"
          : `el ${DAYS[cr(d).getUTCDay()]} ${cr(d).getUTCDate()}`;
  return `${day}, ${clock(d)}`;
}
export const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** How long between two moments: «40 min», «3 h», «1 día 4 h». */
export function span(from: Date, to: Date = NOW) {
  const min = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const days = Math.floor(h / 24);
  return `${days} ${days === 1 ? "día" : "días"}${h % 24 ? ` ${h % 24} h` : ""}`;
}

/** Late from the moment its date passes until it is ready (R11). */
export const isLate = (o: Order) =>
  !!o.promised &&
  o.promised < NOW &&
  o.state !== "listo" &&
  o.state !== "entregado";
export const toDo = (o: Order) => o.jobs.filter((j) => j.approved && !j.doneAt);
export const since = (o: Order) => o.path[o.state] ?? NOW;
