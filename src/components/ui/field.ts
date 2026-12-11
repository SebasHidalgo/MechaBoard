import { cn } from "@/lib/utils";

// Shared text-field look: field-grey border, white field, ink when hovered or focused, crimson on aria-invalid.
export const fieldClass =
  "w-full rounded-control border-2 border-input bg-surface-raised px-3.5 font-sans text-app-field text-ink transition-[border-color,background-color] duration-(--duration-fast) ease-standard placeholder:text-ink-placeholder hover:border-border-strong focus-visible:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-sunken disabled:text-ink-muted aria-invalid:border-danger aria-invalid:bg-danger-soft aria-invalid:focus-visible:outline-danger";

// The native select under `Select` (select.tsx), the field itself before the scripts. As tall as an Input.
export const selectClass = cn(
  fieldClass,
  "min-h-13 cursor-pointer appearance-none py-1 pr-9 text-app-body",
);

// A choice's legend sits over its control as a label does (gap-1.5); a group's, over its fields' labels.
export const legendClass = "mb-1.5 text-app-label font-bold";
export const groupLegendClass = "mb-3 text-app-label font-bold";
