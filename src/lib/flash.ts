import type { ToastSpec } from "./toast-store";

// Answers after a redirect travel as ?aviso=<code>: a link can never put its own words in a toast.
const FLASH = {
  salio: { variant: "success", text: "Salió del taller." },
  "perfil-guardado": { variant: "success", text: "Cambios guardados." },
  "taller-guardado": {
    variant: "success",
    text: "Datos del taller guardados.",
  },
  "invitacion-enviada": { variant: "success", text: "Invitación enviada." },
  "sesion-abierta": {
    variant: "error",
    text: "No se pudo cerrar la sesión. Intente de nuevo.",
  },
} as const satisfies Record<string, Omit<ToastSpec, "id">>;

export type FlashCode = keyof typeof FLASH;

export function flashOf(code: string | null): Omit<ToastSpec, "id"> | null {
  return code && Object.hasOwn(FLASH, code) ? FLASH[code as FlashCode] : null;
}
