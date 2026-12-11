"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";

// Uncontrolled: a tap before the scripts arrive is what gets sent; CSS (has-checked) draws it.
export function RoleFormChoice({
  options,
  defaultValue = "",
  legend,
  hint,
  error,
  disabled = false,
}: {
  options: [string, string];
  defaultValue?: string;
  legend: string;
  hint?: string;
  // The question's own problem, said at it (docs/design-system.md, "Messages").
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const items = [
    { value: "masculine", label: options[0] },
    { value: "feminine", label: options[1] },
  ];
  const described =
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") ||
    undefined;
  return (
    <fieldset className="grid gap-2" aria-describedby={described}>
      <legend className={legendClass}>{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className="text-app-label text-ink-muted">
          {hint}
        </p>
      )}
      <div className="grid gap-2 min-[420px]:grid-cols-2">
        {items.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex min-h-tap cursor-pointer items-center justify-center rounded-control border-2 bg-surface-raised px-3 text-center font-bold transition-colors duration-(--duration-fast) ease-standard has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
              error ? "border-danger" : "border-border-strong",
            )}
          >
            <input
              type="radio"
              name="roleForm"
              value={o.value}
              defaultChecked={defaultValue === o.value}
              disabled={disabled}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </fieldset>
  );
}
