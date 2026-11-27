// Which role can do what: the one map the interface mirrors and the server checks before every
// action (docs/tenancy.md, "Roles"). The database holds the same rules in app.manages().
export const ROLES = ["owner", "admin", "reception", "mechanic"] as const;
export type Role = (typeof ROLES)[number];

// Whom each role manages: a member's current role and their new role must both be in the list.
/** @internal */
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
  | { action: "handOver"; target: Role; stayAs: Role };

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
