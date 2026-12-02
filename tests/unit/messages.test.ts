import { describe, expect, it } from "vitest";
import { BusyError, NotMemberError, RoleChangedError } from "@/server/db";
import { mapDbError } from "@/server/db/errors";
import { TenantError } from "@/server/db/tenant";
import { RowChangedError } from "@/server/modules/shops/members";
import { describeError } from "@/server/modules/shops/messages";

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

  it("does not blame the person's access for a guard's refusal, which is a bug", () => {
    // Nothing explains it: the action builder logs it as a failure with an id.
    expect(describeError(new TenantError())).toBeUndefined();
    expect(describeError(new Error())).toBeUndefined();
  });
});
