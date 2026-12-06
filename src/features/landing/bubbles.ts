// The customer's side of the day: questions and missed calls, never testimonials.
export type Bubble = {
  text: string;
  call?: boolean;
  // Hand-placed still pile: [left %, row from the floor, degrees]; p for phones, d for desktop.
  p?: [number, number, number];
  d?: [number, number, number];
};

const Q = {
  ya: "¿Ya está mi carro?",
  rev: "¿Ya lo revisaron?",
  hoy: "¿Me lo tienen para hoy?",
  cuanto: "¿Cuánto me va a salir?",
  y: "¿Y?",
  ya2: "¿Ya?",
  hora: "¿A qué hora paso?",
  foto: "¿Me manda una foto?",
  como: "Buenas, ¿cómo va?",
  hoysi: "¿Hoy sí?",
  rep: "¿Ya le pusieron el repuesto?",
  recoger: "¿Lo puedo pasar a recoger?",
};

export const bubbles: Bubble[] = [
  { text: Q.ya, p: [2, 0, -1], d: [2, 0, -1] },
  { text: "Llamada perdida (3)", call: true, p: [45, 0, 1], d: [16, 0, 1] },
  { text: Q.rev, p: [12, 2, -2], d: [32, 0, -2] },
  { text: Q.y, p: [58, 1, -6], d: [45, 0, 4] },
  { text: Q.hoy, p: [4, 1, 1], d: [51, 0, -1] },
  { text: Q.cuanto, p: [50, 2, 2], d: [69, 0, 1] },
  { text: "Llamada perdida (2)", call: true, p: [22, 3, -3], d: [5, 1, 2] },
  { text: Q.ya2, p: [78, 1, 5], d: [22, 1, -5] },
  { text: Q.hora, d: [28, 1, 2] },
  { text: Q.ya, d: [60, 1, -2] },
  { text: Q.foto, d: [85, 0, -2] },
  { text: "Llamada perdida (4)", call: true, d: [10, 2, -2] },
  { text: Q.como, d: [77, 1, 3] },
  { text: Q.rev, d: [66, 2, 1] },
  { text: Q.y, d: [84, 2, -3] },
  { text: Q.hoy },
  { text: Q.ya },
  { text: Q.hoysi },
  { text: Q.rep },
  { text: "Llamada perdida (3)", call: true },
  { text: Q.cuanto },
  { text: Q.ya2 },
  { text: Q.recoger },
  { text: Q.ya },
  { text: Q.hora },
  { text: "Llamada perdida (5)", call: true },
  { text: Q.rev },
  { text: Q.foto },
  { text: Q.y },
  { text: Q.hoy },
  { text: Q.como },
  { text: Q.ya },
  { text: Q.hoysi },
  { text: "Llamada perdida (2)", call: true },
  { text: Q.cuanto },
  { text: Q.ya },
];

export const PHONE_COUNT = 18;
