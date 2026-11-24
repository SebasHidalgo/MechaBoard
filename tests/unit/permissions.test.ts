import { describe, expect, it } from "vitest";
import { ForbiddenError, assertCan, can } from "@/server/db/permissions";

describe("who can do what", () => {
  it.each([
    ["owner", true],
    ["admin", true],
    ["reception", false],
    ["mechanic", false],
  ] as const)("%s manages the shop's settings and members: %s", (role, ok) => {
    expect(can(role, "shop.settings.manage")).toBe(ok);
    expect(can(role, "shop.members.manage")).toBe(ok);
  });

  it("assertCan refuses with ForbiddenError", () => {
    expect(() => assertCan("mechanic", "shop.settings.manage")).toThrow(
      ForbiddenError,
    );
    expect(() => assertCan("owner", "shop.settings.manage")).not.toThrow();
  });
});
