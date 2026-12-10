import type { Role } from "@/shared/permissions";

// What the team page's pieces share; what they show only mirrors the map, and the server checks.

export type Option = { value: Role; label: string };

// A row on its way out collapses and fades before the server's answer removes it: no jump.
export const leaving =
  "transition-[opacity,transform,grid-template-rows,padding,border-color] duration-(--duration-base) ease-standard";
