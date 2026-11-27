import "server-only";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import {
  InvitationError,
  LastOwnerError,
  NotMemberError,
  RoleChangedError,
  ShopLimitError,
} from "@/server/db";
import { ForbiddenError } from "@/shared/permissions";
import {
  INVITATION_EMAILS_PER_HOUR,
  InviteEmailError,
  NotFoundError,
} from "./members";

// A hidden field that did not pass: nothing the person can fix but try again.
export const COULD_NOT_SAVE = "No pudimos guardar el cambio. Intente de nuevo.";

// What the person reads when the server or the database refuses a change; nothing for an error
// no rule explains, which the action builder logs as a failure with an id.
export function describeError(e: unknown): string | undefined {
  if (e instanceof LastOwnerError)
    return "Usted es el único dueño del taller. Nombre a otro dueño antes de salir o de cambiar su rol.";
  if (e instanceof ShopLimitError)
    return `Esa persona ya tiene ${MAX_OWNED_SHOPS} talleres a su nombre, el máximo por ahora.`;
  if (e instanceof ForbiddenError) return "Su rol no permite esta acción.";
  if (e instanceof NotFoundError)
    return "Eso ya no está en el taller. Vuelva a cargar la página.";
  if (e instanceof NotMemberError)
    return "Usted ya no es parte de este taller. Vuelva a cargar la página.";
  if (e instanceof RoleChangedError)
    return "Su rol en el taller cambió. Vuelva a cargar la página para ver lo que puede hacer ahora.";
  if (e instanceof InvitationError) return describeInvitation(e.reason);
  if (e instanceof InviteEmailError)
    switch (e.reason) {
      case "already_member":
        return `${e.memberName ?? "Esa persona"} ya es parte del taller.`;
      case "pending":
        return "Esa dirección ya tiene una invitación pendiente; puede reenviarla desde la lista.";
      case "limit":
        return `El taller ya envió ${INVITATION_EMAILS_PER_HOUR} invitaciones por correo en la última hora. Espere un rato o comparta un enlace.`;
    }
  return undefined;
}

export function describeInvitation(reason: InvitationError["reason"]) {
  switch (reason) {
    case "not_found":
      return "Este enlace no existe. Revise que lo haya copiado completo.";
    case "replaced":
      return "Este enlace fue reemplazado por uno más reciente; revise su correo.";
    case "expired":
      return "Este enlace venció. Pida uno nuevo en su taller.";
    case "used":
      return "Este enlace ya fue usado. Cada enlace sirve una sola vez.";
    case "revoked":
      return "Este enlace fue revocado por el taller.";
    case "already_member":
      return "Usted ya es parte de este taller.";
    case "wrong_account":
      return "Esta invitación es para otra dirección de correo. Entre con la cuenta que recibió el correo.";
  }
}

// A field of the shop's details that did not pass, when creating the shop or editing it.
export const SHOP_FIELD_ERRORS = {
  name: "Escriba el nombre del taller.",
  canton: "Elija la provincia y el cantón del taller.",
  phone: "Escriba los 8 dígitos del teléfono del taller.",
} as const;
