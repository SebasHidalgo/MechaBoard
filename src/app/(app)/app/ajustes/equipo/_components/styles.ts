import { fieldClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import type { Role } from "@/shared/permissions";

// What the team page's pieces share; what they show only mirrors the map, and the server checks.

export type Option = { value: Role; label: string };

export const selectClass = cn(
  fieldClass,
  "min-h-tap cursor-pointer appearance-none py-1 pr-9 text-app-body",
);

// A row on its way out collapses and fades before the server's answer removes it: no jump.
export const leaving =
  "transition-[opacity,transform,grid-template-rows,padding,border-color] duration-(--duration-base) ease-standard";
