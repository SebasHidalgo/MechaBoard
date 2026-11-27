import { describe, expect, it } from "vitest";
import { NotMemberError, RoleChangedError } from "@/server/db";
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

  it("does not blame the person's access for a guard's refusal, which is a bug", () => {
    // Nothing explains it: the action builder logs it as a failure with an id.
    expect(describeError(new TenantError())).toBeUndefined();
    expect(describeError(new Error())).toBeUndefined();
  });
});
