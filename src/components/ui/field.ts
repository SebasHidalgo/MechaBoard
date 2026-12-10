import { cn } from "@/lib/utils";

// Shared text-field look: field-grey border, white field, ink when hovered or focused, crimson on aria-invalid.
export const fieldClass =
  "w-full rounded-control border-2 border-input bg-surface-raised px-3.5 font-sans text-app-field text-ink transition-[border-color,background-color] duration-(--duration-fast) ease-standard placeholder:text-ink-muted hover:border-border-strong focus-visible:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-sunken disabled:text-ink-muted aria-invalid:border-danger aria-invalid:bg-danger-soft aria-invalid:focus-visible:outline-danger";

// A native select, with the chevron beside it (chevron.tsx): it works before the scripts.
export const selectClass = cn(
  fieldClass,
  "min-h-tap cursor-pointer appearance-none py-1 pr-9 text-app-body",
);
