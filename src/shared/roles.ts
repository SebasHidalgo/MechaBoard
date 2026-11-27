import { ROLES, can, type Role } from "./permissions";

// What each role can do, in words, read off the permission map so the text can never drift from
// the rules. Used to say what a role change gains and loses.
const PLURAL: Record<Role, string> = {
  owner: "dueños",
  admin: "administradores",
  reception: "recepcionistas",
  mechanic: "mecánicos",
};

function abilities(role: Role): string[] {
  const out = ROLES.filter((r) => can(role, { action: "invite", role: r })).map(
    (r) => `invitar y quitar ${PLURAL[r]}`,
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

// How a role reads is each person's own choice (their profile); until they choose, the masculine
// form. Never inferred from the name. Guillermo's decision.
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
