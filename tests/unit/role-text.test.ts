import { describe, expect, it } from "vitest";
import { describeRoleChange } from "@/shared/roles";

// What a role change means, in words, derived from the permission map (never written by hand).
describe("describeRoleChange", () => {
  it("an admin made owner gains the owner-only powers", () => {
    const d = describeRoleChange("admin", "owner");
    expect(d.gains).toEqual([
      "invitar y quitar personas con el rol Dueño",
      "invitar y quitar personas con el rol Administración",
      "ver el historial",
      "traspasar el taller",
    ]);
    expect(d.losses).toEqual([]);
  });

  it("an owner made mechanic loses everything a mechanic lacks", () => {
    const d = describeRoleChange("owner", "mechanic");
    expect(d.gains).toEqual([]);
    expect(d.losses).toEqual([
      "invitar y quitar personas con el rol Dueño",
      "invitar y quitar personas con el rol Administración",
      "invitar y quitar personas con el rol Recepción",
      "invitar y quitar personas con el rol Mecánico",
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
