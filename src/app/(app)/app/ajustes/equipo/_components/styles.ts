import type { Role } from "@/shared/permissions";

// What the team page's pieces share; what they show only mirrors the map, and the server checks.

export type Option = { value: Role; label: string };

// A row on its way out collapses and fades before the server's answer removes it: no jump. Never on a row at rest (docs/design-system.md, F2-J5).
export const leaving =
  "grid-rows-[0fr] border-transparent p-0 opacity-0 transition-[opacity,grid-template-rows,padding,border-color] duration-(--duration-base) ease-standard";
