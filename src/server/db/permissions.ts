// Which role can do what. The server checks this before every action; the UI only mirrors it.
export const ROLES = ["owner", "admin", "reception", "mechanic"] as const;
export type Role = (typeof ROLES)[number];

const PERMISSIONS = {
  "shop.settings.manage": ["owner", "admin"],
  "shop.members.manage": ["owner", "admin"],
} as const satisfies Record<string, readonly Role[]>;
type Action = keyof typeof PERMISSIONS;

export class ForbiddenError extends Error {
  name = "ForbiddenError";
}

export function can(role: Role, action: Action) {
  return (PERMISSIONS[action] as readonly Role[]).includes(role);
}

export function assertCan(role: Role, action: Action) {
  if (!can(role, action))
    throw new ForbiddenError(`The ${role} role cannot ${action}`);
}
