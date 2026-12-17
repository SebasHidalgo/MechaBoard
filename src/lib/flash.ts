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
  "invitacion-mandada": { variant: "success", text: "Invitación mandada." },
  "invitacion-sin-correo": {
    variant: "warning",
    text: "La invitación quedó creada, pero el correo no salió. Puede reintentar desde la lista.",
  },
  "borrador-vencido": {
    variant: "info",
    text: "Pasaron más de 10 minutos y no se mandó nada. Escriba la invitación de nuevo.",
  },
  "borrador-cambiado": {
    variant: "warning",
    text: "Esta invitación cambió en otra pestaña. Revise la que se ve ahora antes de mandarla.",
  },
  "cliente-agregado": { variant: "success", text: "Cliente agregado." },
  "cliente-guardado": { variant: "success", text: "Cambios guardados." },
  "cliente-no-esta": {
    variant: "warning",
    text: "Ese cliente ya no está en el taller.",
  },
  "vehiculo-agregado": { variant: "success", text: "Vehículo agregado." },
  "vehiculo-guardado": { variant: "success", text: "Cambios guardados." },
  "dueno-cambiado": { variant: "success", text: "Dueño cambiado." },
  "vehiculo-no-esta": {
    variant: "warning",
    text: "Ese vehículo ya no está en el taller.",
  },
  "recepcion-lo-suyo": {
    variant: "success",
    text: "Se guardó lo suyo sobre lo de la otra persona.",
  },
  "recepcion-lo-otro": {
    variant: "info",
    text: "Quedó lo que guardó la otra persona.",
  },
  "recepcion-no-esta": {
    variant: "warning",
    text: "Esa recepción ya no está: la descartaron, o pasó 7 días sin cambios.",
  },
  "recepcion-lista": {
    variant: "success",
    text: "Recepción lista: el vehículo quedó recibido.",
  },
  "recepcion-recibida": {
    variant: "info",
    text: "Esa recepción ya se recibió: así quedó.",
  },
  "recepcion-paso-sin-guardar": {
    variant: "warning",
    text: "Esa recepción ya se recibió: lo que usted escribió en ese paso no se guardó. Así quedó.",
  },
  "factor-listo": {
    variant: "success",
    text: "Listo: su app autenticadora quedó configurada.",
  },
  "sesion-abierta": {
    variant: "error",
    text: "No se pudo cerrar la sesión. Intente de nuevo.",
  },
} as const satisfies Record<string, Omit<ToastSpec, "id">>;

export type FlashCode = keyof typeof FLASH;

export function flashOf(code: string | null): Omit<ToastSpec, "id"> | null {
  return code && Object.hasOwn(FLASH, code) ? FLASH[code as FlashCode] : null;
}
