import { ROLES, can, type Role } from "./permissions";

/** A role named in general, for no one in particular: neutral (Guillermo's decision). */
export function roleName(role: Role) {
  return NAMES[role];
}
const NAMES: Record<Role, string> = {
  owner: "Dueño",
  admin: "Administración",
  reception: "Recepción",
  mechanic: "Mecánico",
};

// Role abilities in words, read off the permission map so the text never drifts from the rules.
function abilities(role: Role): string[] {
  const out = ROLES.filter((r) => can(role, { action: "invite", role: r })).map(
    (r) => `invitar y quitar personas con el rol ${roleName(r)}`,
  );
  if (can(role, { action: "viewTeam" })) out.push("ver el equipo");
  if (can(role, { action: "editShop" }))
    out.push("cambiar los datos del taller");
  if (can(role, { action: "readAudit" })) out.push("ver el historial");
  if (can(role, { action: "handOver", target: "mechanic", stayAs: "admin" }))
    out.push("traspasar el taller");
  return out;
}

export function describeRoleChange(from: Role, to: Role) {
  const before = abilities(from);
  const after = abilities(to);
  return {
    gains: after.filter((a) => !before.includes(a)),
    losses: before.filter((a) => !after.includes(a)),
  };
}

// Each person's choice; masculine until they choose, never guessed from a name. Guillermo's call.
export type RoleForm = "masculine" | "feminine";
const LABELS: Record<Role, [string, string]> = {
  owner: ["Dueño", "Dueña"],
  admin: ["Administrador", "Administradora"],
  reception: ["Recepción", "Recepción"],
  mechanic: ["Mecánico", "Mecánica"],
};
export function roleLabel(role: Role, form?: RoleForm | null) {
  return LABELS[role][form === "feminine" ? 1 : 0];
}
