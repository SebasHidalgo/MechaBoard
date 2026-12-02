import { describe, expect, it } from "vitest";
import { roleLabel, roleName } from "@/shared/roles";

describe("how a role reads", () => {
  it("is the person's choice; masculine until they choose; Recepción never changes", () => {
    expect(roleLabel("owner")).toBe("Dueño");
    expect(roleLabel("owner", null)).toBe("Dueño");
    expect(roleLabel("owner", "feminine")).toBe("Dueña");
    expect(roleLabel("admin", "feminine")).toBe("Administradora");
    expect(roleLabel("mechanic", "masculine")).toBe("Mecánico");
    expect(roleLabel("mechanic", "feminine")).toBe("Mecánica");
    expect(roleLabel("reception", "feminine")).toBe("Recepción");
  });
});

// A role named in general, for no one in particular (Guillermo's decision, F1-H3).
describe("a role's own name", () => {
  it("is neutral: Dueño, Administración, Recepción, Mecánico", () => {
    expect(roleName("owner")).toBe("Dueño");
    expect(roleName("admin")).toBe("Administración");
    expect(roleName("reception")).toBe("Recepción");
    expect(roleName("mechanic")).toBe("Mecánico");
  });
});
