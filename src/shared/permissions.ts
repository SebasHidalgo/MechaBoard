import type { OrderMove } from "./order-moves";

// The map the UI mirrors and the server checks; also app.manages() (docs/tenancy.md, "Roles").
export const ROLES = ["owner", "admin", "reception", "mechanic"] as const;
export type Role = (typeof ROLES)[number];

/** Whom each role manages: a member's current and new role must both be in the list. @internal */
export const MANAGES: Record<Role, readonly Role[]> = {
  owner: ROLES,
  admin: ["reception", "mechanic"],
  reception: [],
  mechanic: [],
};

// How high a role sits; nobody raises their own. Reception and mechanic are level.
const RANK: Record<Role, number> = {
  owner: 3,
  admin: 2,
  reception: 1,
  mechanic: 1,
};

/** @internal */
export type Attempt =
  | { action: "editShop" }
  | { action: "viewTeam" }
  | { action: "readAudit" }
  | { action: "invite"; role: Role }
  | { action: "revokeInvitation"; role: Role }
  | { action: "changeRole"; target: Role; to: Role; self?: boolean }
  | { action: "removeMember"; target: Role; self?: boolean }
  | { action: "leave" }
  | { action: "handOver"; target: Role; stayAs: Role }
  // Customers and vehicles (R12, docs/f2.md): changing an owner is an edit.
  | { action: "editCustomers" }
  | { action: "viewCustomerContacts" }
  | { action: "viewFullIdNumber" }
  | { action: "readCustomerTrail" }
  | { action: "eraseCustomer" }
  | { action: "exportCustomer" }
  // Answering the notice of a customer due to be erased (R15, F2-K2).
  | { action: "keepCustomer" }
  // Clientes, the section (F2-D); a mechanic reaches a vehicle through its reception.
  | { action: "browseCustomers" }
  // Receiving a vehicle and its drafts (F2-F); a mechanic reads a reception once received.
  | { action: "receiveVehicles" }
  // A received reception (R12, F2-H2): reception corrects it on the day it was received only, in Costa Rica.
  | { action: "correctReception"; sameDay: boolean }
  | { action: "voidReception" }
  // The customer's link (R10, F2-J): made, sent and revoked by the roles that see contacts.
  | { action: "sendReceptionLink" }
  // An erased customer's reception's words and photos, kept 12 months (R16, F2-I).
  | { action: "readEvidence" }
  // An order's moves (docs/f3.md, R4, R5, R7); in charge, the member the order is assigned to.
  | { action: "moveOrder"; move: OrderMove; inCharge: boolean }
  // Who has an order from now on (R16); free: nobody has it; self: to the person who asks.
  | { action: "assignOrder"; free: boolean; self: boolean };

const manages = (actor: Role, target: Role) => MANAGES[actor].includes(target);

export function can(actor: Role, a: Attempt): boolean {
  switch (a.action) {
    case "editShop":
    case "viewTeam":
      return actor === "owner" || actor === "admin";
    case "readAudit":
      return actor === "owner";
    case "invite":
    case "revokeInvitation":
      return manages(actor, a.role);
    case "changeRole":
      return (
        a.to !== a.target &&
        manages(actor, a.target) &&
        manages(actor, a.to) &&
        (!a.self || RANK[a.to] < RANK[a.target])
      );
    case "removeMember":
      return !a.self && manages(actor, a.target);
    case "leave":
      return true;
    case "handOver":
      return actor === "owner" && a.stayAs !== "owner";
    case "editCustomers":
    case "viewCustomerContacts":
    case "sendReceptionLink":
    case "browseCustomers":
    case "receiveVehicles":
      return actor !== "mechanic";
    case "viewFullIdNumber":
    case "readCustomerTrail":
    case "readEvidence":
      return actor === "owner" || actor === "admin";
    case "eraseCustomer":
    case "exportCustomer":
    case "keepCustomer":
      return actor === "owner";
    case "correctReception":
      return (
        actor === "owner" ||
        actor === "admin" ||
        (actor === "reception" && a.sameDay)
      );
    case "voidReception":
      return actor === "owner" || actor === "admin";
    // The approval and the delivery are talked over with the customer: never a mechanic's.
    case "moveOrder":
      return actor === "mechanic"
        ? a.move === "advance" && a.inCharge
        : a.move !== "reopen" || actor !== "reception";
    case "assignOrder":
      return actor !== "mechanic" || (a.free && a.self);
  }
}

export class ForbiddenError extends Error {
  name = "ForbiddenError";
}

export function assertCan(actor: Role, attempt: Attempt) {
  if (!can(actor, attempt))
    throw new ForbiddenError(
      `The ${actor} role cannot ${attempt.action} (${JSON.stringify(attempt)})`,
    );
}
