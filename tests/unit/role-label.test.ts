import { describe, expect, it } from "vitest";
import { roleLabel } from "@/server/auth/rules";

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
