import { describe, expect, it } from "vitest";
import {
  AdminInvitationError,
  CatalogDecisionError,
  BusyError,
  InviteLimitError,
  NotMemberError,
  RoleChangedError,
} from "@/server/db";
import { mapDbError } from "@/server/db/errors";
import { TenantError } from "@/server/db/tenant";
import { RowChangedError } from "@/server/modules/shops/members";
import {
  describeError,
  rowChanged,
  toneOf,
} from "@/server/modules/shops/messages";

// What the person reads when their access to the shop changed, one message per case.
describe("describeError", () => {
  it("tells a removed member they are no longer in the shop", () => {
    expect(describeError(new NotMemberError())).toBe(
      "Usted ya no es parte de este taller. Vuelva a cargar la página.",
    );
  });

  // Another tab or person changed it while this page was open: what actually happened, never "reload".
  it.each([
    [
      { row: "invitation", now: "revoked" },
      "Esa invitación ya estaba revocada: la revocaron mientras usted tenía esto abierto.",
    ],
    [
      { row: "invitation", now: "accepted" },
      "Esa invitación ya fue aceptada: la persona ya entró al taller.",
    ],
    [
      { row: "invitation", now: "expired" },
      "Esa invitación venció mientras usted tenía esto abierto.",
    ],
    [
      { row: "invitation", now: "gone" },
      "Esa invitación ya no está pendiente: cambió mientras usted tenía esto abierto.",
    ],
    [
      { row: "member", now: "gone" },
      "Esa persona ya no está en el taller: salió o la quitaron mientras usted tenía esto abierto.",
    ],
    [
      {
        row: "member",
        now: "role",
        name: "Carlos Jiménez",
        role: "reception",
        roleForm: null,
      },
      "Carlos Jiménez ahora es Recepción: cambió mientras usted tenía esto abierto.",
    ],
    [
      {
        row: "member",
        now: "role",
        name: "Ana Quesada",
        role: "admin",
        roleForm: "feminine",
      },
      "Ana Quesada ahora es Administradora: cambió mientras usted tenía esto abierto.",
    ],
  ] as const)("%j", (change, text) => {
    expect(describeError(new RowChangedError(change))).toBe(text);
  });

  it("tells a member whose role changed", () => {
    expect(describeError(new RoleChangedError())).toBe(
      "Su rol en el taller cambió. Vuelva a cargar la página para ver lo que puede hacer ahora.",
    );
  });

  // withShop's lock and statement timeouts, and Prisma's own: nothing was saved, so a retry works.
  it("tells a person the shop was busy, for every timeout, and to try again", () => {
    for (const error of [
      { meta: { driverAdapterError: { cause: { originalCode: "55P03" } } } },
      { meta: { driverAdapterError: { cause: { originalCode: "57014" } } } },
      { code: "P2028" },
    ]) {
      const e = mapDbError(Object.assign(new Error("db"), error));
      expect(e).toBeInstanceOf(BusyError);
      expect(describeError(e)).toBe(
        "El taller está ocupado con otro cambio en este momento. Intente de nuevo en unos segundos.",
      );
    }
  });

  it.each([
    [
      "open",
      "El taller ya tiene 30 invitaciones abiertas. Anule las que ya no necesite y vuelva a intentarlo.",
    ],
    [
      "hourly",
      "El taller ya creó 20 invitaciones en la última hora. Espere un rato y vuelva a intentarlo.",
    ],
  ] as const)(
    "says what to do when the shop's links are full: %s",
    (reason, text) => {
      expect(describeError(new InviteLimitError(reason))).toBe(text);
    },
  );

  it.each([
    [
      "open",
      "Ese correo ya tiene una invitación abierta. Reenvíela o anúlela en Invitaciones.",
      "warning",
    ],
    [
      "daily_limit",
      "Ya se mandaron 20 invitaciones en las últimas 24 horas. Espere y vuelva a intentarlo.",
      "warning",
    ],
    [
      "email_limit",
      "Ya salieron 20 correos de invitación en la última hora. Espere un rato y vuelva a intentarlo.",
      "warning",
    ],
    [
      "changed",
      "Esa invitación cambió mientras tanto: ya se usó, venció o la anularon.",
      "info",
    ],
  ] as const)(
    "says what happened to an admin's invitation: %s",
    (reason, text, tone) => {
      expect(describeError(new AdminInvitationError(reason))).toBe(text);
      expect(toneOf(new AdminInvitationError(reason))).toBe(tone);
    },
  );

  it.each([
    [
      "changed",
      "Eso se respondió en otra pestaña, o el catálogo cambió, mientras usted tenía esto abierto. Así está ahora.",
      "info",
      true,
    ],
    [
      "in_use",
      "Un vehículo ya usa ese nombre: no se puede quitar. Si está mal escrito, corríjalo.",
      "warning",
      true,
    ],
    [
      "exists",
      "Eso ya está en el catálogo: elíjalo con «Es este».",
      "warning",
      false,
    ],
    [
      "invalid",
      "Escriba otro nombre: de 1 a 60 caracteres, con alguna letra o número.",
      "warning",
      false,
    ],
    [
      "invalid_make",
      "Escriba otro nombre: de 1 a 60 caracteres, con alguna letra o número.",
      "warning",
      false,
    ],
  ] as const)(
    "says why an answer over the catalog was not written: %s",
    (reason, text, tone, redrawn) => {
      const e = new CatalogDecisionError(reason);
      expect(describeError(e)).toBe(text);
      expect(toneOf(e)).toBe(tone);
      expect(rowChanged(e)).toBe(redrawn);
    },
  );

  it("closes the dialog when an admin's invitation changed in another tab, and only then", () => {
    expect(rowChanged(new AdminInvitationError("changed"))).toBe(true);
    expect(rowChanged(new AdminInvitationError("open"))).toBe(false);
  });

  it("does not blame the person's access for a guard's refusal, which is a bug", () => {
    // Nothing explains it: the action builder logs it as a failure with an id.
    expect(describeError(new TenantError())).toBeUndefined();
    expect(describeError(new Error())).toBeUndefined();
  });
});
