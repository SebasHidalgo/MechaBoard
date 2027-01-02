import { roleName } from "@/shared/roles";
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
  // Erased from its page (F2-K); a second tab finds it erased already.
  "cliente-borrado": {
    variant: "success",
    text: "Se borraron los datos del cliente.",
  },
  "cliente-ya-borrado": {
    variant: "info",
    text: "Los datos de ese cliente ya estaban borrados.",
  },
  // «Conservar» in the board page's list (R15, F2-K2), or a customer someone answered for meanwhile.
  "cliente-conservado": {
    variant: "success",
    text: "Se conservan los datos. En un año se le pregunta de nuevo.",
  },
  "cliente-ya-respondido": {
    variant: "info",
    text: "Ese cliente ya no está en la lista: alguien ya respondió.",
  },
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
  "foto-quitada": { variant: "success", text: "Se quitó la foto." },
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
  // Received for the customer to accept through their link (F2-J3).
  "recepcion-pendiente": {
    variant: "success",
    text: "Vehículo recibido. Falta que el cliente acepte: envíele el enlace.",
  },
  "recepcion-recibida": {
    variant: "info",
    text: "Esa recepción ya se recibió: así quedó.",
  },
  // What this person sent came after someone else's «Recibir»: said on the reception's page until it is closed.
  "recepcion-de-otra-persona": {
    variant: "warning",
    text: "Otra persona ya recibió este vehículo. Lo que usted escribió no se guardó.",
  },
  "recepcion-sin-descartar": {
    variant: "warning",
    text: "Otra persona ya recibió este vehículo: ya no se puede descartar.",
  },
  "recepcion-paso-sin-guardar": {
    variant: "warning",
    text: "Esa recepción ya se recibió: lo que usted escribió en ese paso no se guardó. Así quedó.",
  },
  // A received reception corrected or voided (F2-H2); one that changed meanwhile lands on its page, as it is now.
  "recepcion-corregida": { variant: "success", text: "Corrección guardada." },
  // Its estimated date (F2-J3).
  "fecha-estimada": { variant: "success", text: "Fecha estimada guardada." },
  "fecha-anulada": {
    variant: "warning",
    text: "Esta recepción está anulada: ya no lleva fecha estimada.",
  },
  "fecha-borrado": {
    variant: "warning",
    text: "Los datos del cliente de esta recepción se borraron: ya no lleva fecha estimada.",
  },
  "correccion-anulada": {
    variant: "warning",
    text: "Esta recepción se anuló mientras usted la corregía: su corrección no se guardó.",
  },
  "correccion-plazo": {
    variant: "warning",
    text: `${roleName("reception")} corrige solo el día en que se recibió, y ese día ya pasó: su corrección no se guardó. Pídasela a ${roleName("admin")} o al ${roleName("owner")}.`,
  },
  "correccion-borrado": {
    variant: "warning",
    text: "Los datos del cliente de esta recepción se borraron: ya no se corrige.",
  },
  "recepcion-anulada": { variant: "success", text: "Recepción anulada." },
  "anulacion-borrado": {
    variant: "warning",
    text: "Los datos del cliente de esta recepción se borraron: ya no se anula.",
  },
  "anulacion-entregada": {
    variant: "warning",
    text: "El vehículo ya se entregó: su recepción ya no se anula.",
  },
  "recepcion-ya-anulada": {
    variant: "info",
    text: "Esa recepción ya estaba anulada: así quedó.",
  },
  // An order moved (docs/f3.md, F3-A).
  "orden-diagnostico": {
    variant: "success",
    text: "La orden pasó a «Diagnóstico».",
  },
  "orden-aprobacion": {
    variant: "success",
    text: "Diagnóstico terminado: falta que el cliente apruebe.",
  },
  "orden-reparacion": {
    variant: "success",
    text: "La orden pasó a «En reparación».",
  },
  "orden-lista": {
    variant: "success",
    text: "La orden quedó lista para entregar.",
  },
  "orden-entregada": { variant: "success", text: "Vehículo entregado." },
  "orden-devuelta": { variant: "success", text: "La orden volvió un paso." },
  // Who has it (F3-C).
  "orden-tomada": { variant: "success", text: "La orden quedó a su cargo." },
  "orden-asignada": { variant: "success", text: "Mecánico asignado." },
  "orden-sin-asignar": {
    variant: "success",
    text: "La orden quedó sin asignar.",
  },
  "orden-reabierta": {
    variant: "success",
    text: "Entrega reabierta: la orden volvió a donde estaba.",
  },
  "factor-listo": {
    variant: "success",
    text: "Listo: su app autenticadora quedó configurada.",
  },
  // The catalog's answers (F2-L): one that changes it waits for its next version.
  "catalogo-agregado": {
    variant: "success",
    text: "Respuesta guardada. Los talleres lo ven con la próxima versión del catálogo.",
  },
  "catalogo-ofrecido": {
    variant: "success",
    text: "Respuesta guardada. Se ofrece también para ese tipo con la próxima versión del catálogo.",
  },
  "catalogo-relacionado": {
    variant: "success",
    text: "Respuesta guardada: ya está en el catálogo.",
  },
  "catalogo-de-lado": {
    variant: "success",
    text: "Quedó de lado: no entra al catálogo.",
  },
  // Answered from another tab, or loaded by a deploy, since the page was drawn.
  "catalogo-cambiado": {
    variant: "info",
    text: "Eso se respondió en otra pestaña, o el catálogo cambió, mientras usted tenía esto abierto. Así está ahora.",
  },
  "catalogo-deshecho": { variant: "success", text: "Respuesta deshecha." },
  "sesion-abierta": {
    variant: "error",
    text: "No se pudo cerrar la sesión. Intente de nuevo.",
  },
} as const satisfies Record<string, Omit<ToastSpec, "id">>;

export type FlashCode = keyof typeof FLASH;

export const flashText = (code: FlashCode) => FLASH[code].text;

export function flashOf(code: string | null): Omit<ToastSpec, "id"> | null {
  return code && Object.hasOwn(FLASH, code) ? FLASH[code as FlashCode] : null;
}
