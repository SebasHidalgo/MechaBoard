import { describe, expect, it } from "vitest";
import { BusyError, NotMemberError, RoleChangedError } from "@/server/db";
import { mapDbError } from "@/server/db/errors";
import { TenantError } from "@/server/db/tenant";
import { describeError } from "@/server/modules/shops/messages";

// What the person reads when their access to the shop changed, one message per case.
describe("describeError", () => {
  it("tells a removed member they are no longer in the shop", () => {
    expect(describeError(new NotMemberError())).toBe(
      "Usted ya no es parte de este taller. Vuelva a cargar la página.",
    );
  });

  it("tells a member whose role changed", () => {
    expect(describeError(new RoleChangedError())).toBe(
      "Su rol en el taller cambió. Vuelva a cargar la página para ver lo que puede hacer ahora.",
    );
  });

  // A lock or a statement past withShop's timeout, or Prisma's own limit on the transaction: nothing
  // was saved, and a retry works.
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
