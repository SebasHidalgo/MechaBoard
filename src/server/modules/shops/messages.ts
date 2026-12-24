import "server-only";
import { brand } from "@/lib/brand";
import {
  AdminInvitationError,
  AdminOnlyError,
  CatalogDecisionError,
  BusyError,
  InvitationError,
  LastOwnerError,
  NotMemberError,
  RoleChangedError,
  StaleSaveError,
} from "@/server/db";
import {
  SHOP_INVITATIONS_PER_DAY,
  SHOP_INVITATION_EMAILS_PER_HOUR,
} from "@/server/modules/admin/invitations";
import { ForbiddenError } from "@/shared/permissions";
import { roleLabel } from "@/shared/roles";
import type { Tone } from "@/shared/result";
import {
  INVITATION_EMAILS_PER_HOUR,
  INVITATIONS_OPEN_PER_SHOP,
  INVITATIONS_PER_HOUR,
  InviteEmailError,
  InviteLimitError,
  RowChangedError,
  type RowChange,
} from "./members";

// A lock or a statement past a transaction's timeout: nothing was saved, and a retry works.
export const BUSY =
  "El taller está ocupado con otro cambio en este momento. Intente de nuevo en unos segundos.";
// The same, before there is a shop (creating one): what another change holds is the person's account.
export const ACCOUNT_BUSY =
  "Hay otro cambio en curso en su cuenta. Intente de nuevo en unos segundos.";

// A hidden field that did not pass: nothing the person can fix but try again.
export const COULD_NOT_SAVE = "No pudimos guardar el cambio. Intente de nuevo.";
/** A text that holds a NUL character, at its field: the database's text takes none. */
export const NO_NUL =
  "Este texto trae un carácter que no se puede guardar. Bórrelo y escríbalo de nuevo.";

/** A form's save refused because someone else saved first (docs/forms.md, "Someone else's save"): the form shows whose and what; these words, when there is nothing to compare. */
export const SAVED_ELSEWHERE =
  "Alguien guardó otros cambios mientras usted escribía. Revise los datos y guarde de nuevo.";

// A row the page still shows changed: the page renders again as it is now, and its dialog closes.
export const rowChanged = (e: unknown) =>
  e instanceof RowChangedError ||
  e instanceof StaleSaveError ||
  (e instanceof AdminInvitationError && e.reason === "changed") ||
  (e instanceof CatalogDecisionError &&
    (e.reason === "changed" || e.reason === "in_use"));

const MEANWHILE = "mientras usted tenía esto abierto";
// What the row is now, in the words of the toast that closes its dialog.
function describeChange(c: RowChange) {
  if (c.row === "invitation")
    switch (c.now) {
      case "revoked":
        return `Esa invitación ya estaba revocada: la revocaron ${MEANWHILE}.`;
      case "accepted":
        return "Esa invitación ya fue aceptada: la persona ya entró al taller.";
      case "expired":
        return `Esa invitación venció ${MEANWHILE}.`;
      case "gone":
        return `Esa invitación ya no está pendiente: cambió ${MEANWHILE}.`;
    }
  if (c.now === "gone")
    return `Esa persona ya no está en el taller: salió o la quitaron ${MEANWHILE}.`;
  return `${c.name} ahora es ${roleLabel(c.role, c.roleForm)}: cambió ${MEANWHILE}.`;
}

// What the person reads for a refusal; nothing for an error no rule explains (logged with an id).
export function describeError(e: unknown): string | undefined {
  if (e instanceof LastOwnerError)
    return "Nadie más tiene el rol Dueño en este taller. Antes de salir o de cambiar su rol, dé el rol Dueño a otra persona.";
  if (e instanceof ForbiddenError) return "Su rol no permite esta acción.";
  if (e instanceof RowChangedError) return describeChange(e.change);
  if (e instanceof StaleSaveError) return SAVED_ELSEWHERE;
  if (e instanceof NotMemberError)
    return "Usted ya no es parte de este taller. Vuelva a cargar la página.";
  if (e instanceof RoleChangedError)
    return "Su rol en el taller cambió. Vuelva a cargar la página para ver lo que puede hacer ahora.";
  if (e instanceof InvitationError) return describeInvitation(e.reason).message;
  if (e instanceof BusyError) return BUSY;
  if (e instanceof InviteLimitError)
    return e.reason === "open"
      ? `El taller ya tiene ${INVITATIONS_OPEN_PER_SHOP} invitaciones abiertas. Anule las que ya no necesite y vuelva a intentarlo.`
      : `El taller ya creó ${INVITATIONS_PER_HOUR} invitaciones en la última hora. Espere un rato y vuelva a intentarlo.`;
  if (e instanceof InviteEmailError)
    switch (e.reason) {
      case "already_member":
        return `${e.memberName ?? "Esa persona"} ya es parte del taller.`;
      case "pending":
        return "Esa dirección ya tiene una invitación pendiente; puede reenviarla desde la lista.";
      case "limit":
        return `El taller ya envió ${INVITATION_EMAILS_PER_HOUR} invitaciones por correo en la última hora. Espere un rato o comparta un enlace.`;
    }
  if (e instanceof AdminInvitationError) return ADMIN_INVITATION[e.reason];
  if (e instanceof CatalogDecisionError) return CATALOG[e.reason];
  if (e instanceof AdminOnlyError)
    return "Esa cuenta es de Administración: no puede ser parte de un taller.";
  return undefined;
}

const CATALOG_NAME =
  "Escriba otro nombre: de 1 a 60 caracteres, con alguna letra o número.";
const CATALOG: Record<CatalogDecisionError["reason"], string> = {
  changed: `Eso se respondió en otra pestaña, o el catálogo cambió, ${MEANWHILE}. Así está ahora.`,
  in_use:
    "Un vehículo ya usa ese nombre: no se puede quitar. Si está mal escrito, corríjalo.",
  exists: "Eso ya está en el catálogo: elíjalo con «Es este».",
  invalid: CATALOG_NAME,
  invalid_make: CATALOG_NAME,
};
// Administración's invitations to open a shop: the limits are Guillermo's (answer 5).
const ADMIN_INVITATION: Record<AdminInvitationError["reason"], string> = {
  open: "Ese correo ya tiene una invitación abierta. Reenvíela o anúlela en Invitaciones.",
  daily_limit: `Ya se mandaron ${SHOP_INVITATIONS_PER_DAY} invitaciones en las últimas 24 horas. Espere y vuelva a intentarlo.`,
  email_limit: `Ya salieron ${SHOP_INVITATION_EMAILS_PER_HOUR} correos de invitación en la última hora. Espere un rato y vuelva a intentarlo.`,
  changed:
    "Esa invitación cambió mientras tanto: ya se usó, venció o la anularon.",
  kind: "La cuenta de ese correo cambió mientras tanto. Vuelva a escribir la invitación.",
};

// A known refusal's toast variant: what passes or can be waited out is a warning, never an error.
export function toneOf(e: unknown): Tone | undefined {
  if (
    e instanceof RowChangedError ||
    (e instanceof AdminInvitationError && e.reason === "changed") ||
    (e instanceof CatalogDecisionError && e.reason === "changed")
  )
    return "info";
  if (e instanceof AdminInvitationError || e instanceof CatalogDecisionError)
    return "warning";
  if (
    e instanceof BusyError ||
    e instanceof StaleSaveError ||
    e instanceof RoleChangedError ||
    e instanceof NotMemberError ||
    e instanceof InviteLimitError ||
    (e instanceof InviteEmailError && e.reason === "limit")
  )
    return "warning";
  return undefined;
}

// Why an invitation link did not let the person in; another email's never says which email.
export type InvitationReason = InvitationError["reason"];
const INVITATION_TEXT: Record<
  InvitationReason,
  { title: string; message: string }
> = {
  not_found: {
    title: "Enlace no encontrado",
    message: "Este enlace no existe. Revise que lo haya copiado completo.",
  },
  replaced: {
    title: "Hay un enlace más reciente",
    message:
      "Este enlace fue reemplazado por uno más reciente; revise su correo.",
  },
  expired: {
    title: "Enlace vencido",
    message: "Este enlace venció. Pida uno nuevo en su taller.",
  },
  used: {
    title: "Enlace ya usado",
    message: "Este enlace ya fue usado. Cada enlace sirve una sola vez.",
  },
  revoked: {
    title: "Enlace revocado",
    message: "Este enlace fue revocado por el taller.",
  },
  wrong_account: {
    title: "Invitación para otro correo",
    message:
      "Esta invitación es para otra dirección de correo. Entre con la cuenta que recibió el correo.",
  },
  already_member: {
    title: "Ya está adentro",
    message: "Usted ya es parte de este taller.",
  },
  shop_gone: {
    title: "El taller ya no existe",
    message: `El taller que le invitó ya no está en ${brand.name}.`,
  },
};
export const describeInvitation = (reason: InvitationReason) =>
  INVITATION_TEXT[reason];

// What the person reads when nothing explains the failure, with the id its log line carries.
export const unexpectedMessage = (errorId: string) =>
  `Algo salió mal. Si vuelve a pasar, escríbanos a ${brand.email} con el código ${errorId}.`;

// A field of the shop's details that did not pass, when creating the shop or editing it.
export const SHOP_FIELD_ERRORS = {
  name: "Escriba el nombre del taller.",
  canton: "Elija la provincia y el cantón del taller.",
  phone: "Escriba los 8 dígitos del teléfono del taller.",
} as const;
