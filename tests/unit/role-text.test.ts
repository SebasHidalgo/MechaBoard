import { describe, expect, it } from "vitest";
import { describeRoleChange } from "@/lib/role-text";

// What a role change means, in words, derived from the permission map (never written by hand).
describe("describeRoleChange", () => {
  it("an admin made owner gains the owner-only powers", () => {
    const d = describeRoleChange("admin", "owner");
    expect(d.gains).toEqual([
      "invitar y quitar dueños",
      "invitar y quitar administradores",
      "ver el historial",
      "traspasar el taller",
    ]);
    expect(d.losses).toEqual([]);
  });

  it("an owner made mechanic loses everything a mechanic lacks", () => {
    const d = describeRoleChange("owner", "mechanic");
    expect(d.gains).toEqual([]);
    expect(d.losses).toEqual([
      "invitar y quitar dueños",
      "invitar y quitar administradores",
      "invitar y quitar recepcionistas",
      "invitar y quitar mecánicos",
      "ver el equipo",
      "cambiar los datos del taller",
      "ver el historial",
      "traspasar el taller",
    ]);
  });

  it("reception and mechanic are level: nothing gained, nothing lost", () => {
    expect(describeRoleChange("reception", "mechanic")).toEqual({
      gains: [],
      losses: [],
    });
  });
});
