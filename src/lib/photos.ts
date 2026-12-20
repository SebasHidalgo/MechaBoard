import { zoneLabel } from "./damage";

// Step 7's photos (docs/f2.md, R9, F2-I): the slots, the sizes the phone sends, and what each refusal says.

/** The five guided views every reception needs, motorcycles too; the dashboard backs step 4's reading. */
export const GUIDED = [
  { slot: "front", label: "Frente", hint: "De frente, con la placa." },
  { slot: "back", label: "Atrás", hint: "Desde atrás, con la placa." },
  {
    slot: "left",
    label: "Lado izquierdo",
    hint: "El lado del chofer, entero.",
  },
  { slot: "right", label: "Lado derecho", hint: "El otro lado, entero." },
  {
    slot: "dashboard",
    label: "Tablero",
    hint: "Encendido: el kilometraje y el combustible.",
  },
] as const;
export type GuidedSlot = (typeof GUIDED)[number]["slot"];
export type PhotoSlot = GuidedSlot | "damage" | "extra";
export const GUIDED_PHOTOS = GUIDED.length;
export const isGuided = (slot: string): slot is GuidedSlot =>
  GUIDED.some((g) => g.slot === slot);

/** Extra photos beside the guided ones and the damages', each with its caption (F2-I2). */
export const EXTRA_PHOTOS_MAX = 4;
/** A sent photo's own form for «Quitar» without scripts (F2-I3): outside the step's form, which its button names. */
export const removalForm = (id: string) => `quitar-foto-${id}`;
export const CAPTION_MAX = 120;

/** What the phone sends: the photo at 1600 px on its long side, its thumbnail at 400, both JPEG without location. */
export const PHOTO_SIDE = 1600;
export const THUMB_SIDE = 400;
export const PHOTO_QUALITY = 0.8;
export const THUMB_QUALITY = 0.7;
/** The bucket's own limit, and the thumbnail's. */
export const PHOTO_BYTES_MAX = 2 * 1024 * 1024;
export const THUMB_BYTES_MAX = 300 * 1024;

/** A photo as a page shows it: its thumbnail's short link, none when it could not be signed. */
export type ShownPhoto = {
  id: string;
  slot: PhotoSlot;
  zone: string | null;
  caption: string | null;
  thumb: string | null;
  // Received: whether the customer saw it when accepting, or it was added after.
  seen?: boolean;
};

/** A width and height fitted within `side` on the long side, never enlarged. */
export function fitWithin(width: number, height: number, side: number) {
  const scale = Math.min(1, side / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Photos in step 7's order: the five slots, then the damages, then the extras, each kept as taken. */
export function inStepOrder<T extends { slot: string }>(photos: T[]) {
  const rank = (slot: string) => {
    const guided = GUIDED.findIndex((g) => g.slot === slot);
    return guided >= 0
      ? guided
      : slot === "damage"
        ? GUIDED.length
        : GUIDED.length + 1;
  };
  return photos.toSorted((a, b) => rank(a.slot) - rank(b.slot));
}

/** A photo's name, for its image's text and its link. */
export function photoName(p: {
  slot: string;
  zone: string | null;
  caption: string | null;
}) {
  const guided = GUIDED.find((g) => g.slot === p.slot);
  if (guided) return guided.label;
  if (p.slot === "damage") return `Daño: ${zoneLabel(p.zone ?? "")}`;
  return p.caption ?? "Otra foto";
}

/** What the photo's route answers, in the person's words. */
export const PHOTO_MESSAGES = {
  archivo:
    "Esa foto no se pudo leer. Tómela de nuevo con la cámara del teléfono.",
  tamano: "Esa foto es demasiado grande. Tómela de nuevo.",
  ninguna:
    "Está marcado «No se pudieron tomar fotos». Desmárquelo y guarde el paso para tomarlas.",
  zona: "Ese daño ya no está marcado en el paso 5.",
  llena: `Caben ${EXTRA_PHOTOS_MAX} fotos más. Quite una para tomar otra.`,
  recibida:
    "Esta recepción ya se recibió. Para agregar una foto, use «Corregir» en su página.",
  cerrada:
    "Esta recepción ya no se puede corregir. Pídaselo a Administración o al Dueño.",
  borrado: "Los datos del cliente de esta recepción se borraron.",
  "no-esta":
    "Esta recepción ya no está: la descartaron, o pasó 7 días sin cambios.",
  red: "La foto no se pudo enviar. Revise la conexión y toque «Reintentar».",
  sesion: "Su sesión terminó. Entre de nuevo para seguir.",
  taller: "Cambió de taller en otra pestaña. Recargue esta página para seguir.",
  guardada: "Esta foto ya la vio el cliente al aceptar: queda en la recepción.",
  leyenda: "Escriba qué muestra la foto.",
} as const;
export type PhotoProblem = keyof typeof PHOTO_MESSAGES;
