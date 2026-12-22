import { describe, expect, it } from "vitest";
import {
  ForbiddenError,
  MANAGES,
  ROLES,
  assertCan,
  can,
} from "@/shared/permissions";

// The rules Guillermo approved (docs/tenancy.md), as the one map the interface and the server share.
describe("whom each role manages", () => {
  it("owners manage everyone; admins only reception and mechanics; the rest nobody", () => {
    expect(MANAGES.owner).toEqual(ROLES);
    expect(MANAGES.admin).toEqual(["reception", "mechanic"]);
    expect(MANAGES.reception).toEqual([]);
    expect(MANAGES.mechanic).toEqual([]);
  });
});

describe("the actions", () => {
  it("inviting and revoking follow the managed roles", () => {
    expect(can("owner", { action: "invite", role: "owner" })).toBe(true);
    expect(can("admin", { action: "invite", role: "mechanic" })).toBe(true);
    expect(can("admin", { action: "invite", role: "admin" })).toBe(false);
    expect(can("admin", { action: "invite", role: "owner" })).toBe(false);
    expect(can("reception", { action: "invite", role: "mechanic" })).toBe(
      false,
    );
    expect(can("admin", { action: "revokeInvitation", role: "owner" })).toBe(
      false,
    );
    expect(
      can("admin", { action: "revokeInvitation", role: "reception" }),
    ).toBe(true);
  });

  it("changing a role needs both the current and the new role managed", () => {
    expect(
      can("owner", { action: "changeRole", target: "mechanic", to: "admin" }),
    ).toBe(true);
    expect(
      can("admin", { action: "changeRole", target: "mechanic", to: "admin" }),
    ).toBe(false);
    expect(
      can("admin", { action: "changeRole", target: "admin", to: "mechanic" }),
    ).toBe(false);
    expect(
      can("admin", {
        action: "changeRole",
        target: "reception",
        to: "mechanic",
      }),
    ).toBe(true);
  });

  it("nobody raises their own role; an owner may step down", () => {
    expect(
      can("admin", {
        action: "changeRole",
        target: "admin",
        to: "owner",
        self: true,
      }),
    ).toBe(false);
    expect(
      can("owner", {
        action: "changeRole",
        target: "owner",
        to: "admin",
        self: true,
      }),
    ).toBe(true);
    expect(
      can("mechanic", {
        action: "changeRole",
        target: "mechanic",
        to: "reception",
        self: true,
      }),
    ).toBe(false);
  });

  it("removing is for managed roles and never oneself; leaving is for everyone", () => {
    expect(can("admin", { action: "removeMember", target: "mechanic" })).toBe(
      true,
    );
    expect(can("admin", { action: "removeMember", target: "admin" })).toBe(
      false,
    );
    expect(
      can("owner", { action: "removeMember", target: "owner", self: true }),
    ).toBe(false);
    for (const role of ROLES) expect(can(role, { action: "leave" })).toBe(true);
  });

  it("only an owner hands the shop over, staying with a lower role", () => {
    expect(
      can("owner", { action: "handOver", target: "mechanic", stayAs: "admin" }),
    ).toBe(true);
    expect(
      can("owner", { action: "handOver", target: "admin", stayAs: "owner" }),
    ).toBe(false);
    expect(
      can("admin", { action: "handOver", target: "mechanic", stayAs: "admin" }),
    ).toBe(false);
  });

  it("the shop's settings are for owners and admins; the audit trail for owners", () => {
    expect(can("admin", { action: "editShop" })).toBe(true);
    expect(can("mechanic", { action: "editShop" })).toBe(false);
    expect(can("admin", { action: "viewTeam" })).toBe(true);
    expect(can("reception", { action: "viewTeam" })).toBe(false);
    expect(can("owner", { action: "readAudit" })).toBe(true);
    expect(can("admin", { action: "readAudit" })).toBe(false);
  });

  it("customers and vehicles follow R12 (docs/f2.md)", () => {
    const by = (a: Parameters<typeof can>[1]) => ROLES.filter((r) => can(r, a));
    expect(by({ action: "editCustomers" })).toEqual([
      "owner",
      "admin",
      "reception",
    ]);
    expect(by({ action: "viewCustomerContacts" })).toEqual([
      "owner",
      "admin",
      "reception",
    ]);
    expect(by({ action: "viewFullIdNumber" })).toEqual(["owner", "admin"]);
    expect(by({ action: "readCustomerTrail" })).toEqual(["owner", "admin"]);
    expect(by({ action: "eraseCustomer" })).toEqual(["owner"]);
    expect(by({ action: "exportCustomer" })).toEqual(["owner"]);
    // Clientes, the section (F2-D): a mechanic reaches a vehicle through its reception.
    expect(by({ action: "browseCustomers" })).toEqual([
      "owner",
      "admin",
      "reception",
    ]);
  });

  it("receiving a vehicle and its drafts are for every role but a mechanic (docs/f2.md, F2-F)", () => {
    expect(ROLES.filter((r) => can(r, { action: "receiveVehicles" }))).toEqual([
      "owner",
      "admin",
      "reception",
    ]);
  });

  it("a received reception is corrected by the owner and the admin any day, by reception the day it was received; voided by the owner and the admin (R12, F2-H2)", () => {
    const by = (a: Parameters<typeof can>[1]) => ROLES.filter((r) => can(r, a));
    expect(by({ action: "correctReception", sameDay: true })).toEqual([
      "owner",
      "admin",
      "reception",
    ]);
    expect(by({ action: "correctReception", sameDay: false })).toEqual([
      "owner",
      "admin",
    ]);
    expect(by({ action: "voidReception" })).toEqual(["owner", "admin"]);
  });

  it("the customer's link is made, sent and revoked by the roles that see contacts (R10, F2-J)", () => {
    expect(
      ROLES.filter((r) => can(r, { action: "sendReceptionLink" })),
    ).toEqual(["owner", "admin", "reception"]);
  });

  it("assertCan refuses with ForbiddenError", () => {
    expect(() => assertCan("mechanic", { action: "editShop" })).toThrow(
      ForbiddenError,
    );
    expect(() => assertCan("owner", { action: "editShop" })).not.toThrow();
  });
});
