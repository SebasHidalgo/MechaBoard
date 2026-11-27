"use client";

import { cn } from "@/lib/utils";

// The one question about how a role reads: two radios drawn as big chips, one tap each, none
// chosen until the person chooses. Used by the name step and the profile. Uncontrolled: a tap
// before the page's scripts arrive is what gets sent, and CSS (has-checked) draws the choice.
export function RoleFormChoice({
  options,
  defaultValue = "",
  legend,
  hint,
  disabled = false,
}: {
  options: [string, string];
  defaultValue?: string;
  legend: string;
  hint?: string;
  disabled?: boolean;
}) {
  const items = [
    { value: "masculine", label: options[0] },
    { value: "feminine", label: options[1] },
  ];
  return (
    <fieldset className="grid gap-2">
      <legend className="text-app-label font-semibold">{legend}</legend>
      {hint && <p className="text-app-label text-ink-muted">{hint}</p>}
      <div className="grid grid-cols-2 gap-2">
        {items.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex min-h-tap cursor-pointer items-center justify-center rounded-control border-2 border-border-strong bg-surface-raised px-3 text-center font-bold transition-colors duration-(--duration-fast) ease-standard has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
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
    </fieldset>
  );
}
