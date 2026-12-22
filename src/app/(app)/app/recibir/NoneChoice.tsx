"use client";

import { Check } from "@phosphor-icons/react/dist/ssr";
import { useId } from "react";
import { FieldError } from "@/components/ui/field-error";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

// A step's choices as chips (steps 4 to 6): a checkbox each, ink once chosen, the keyboard's ring around the whole of it.
export const box =
  "grid size-6 shrink-0 place-items-center rounded-plate border-2 border-border-strong bg-surface-raised text-ink";
export const tick = "size-4 opacity-0 group-has-checked/chip:opacity-100";
export const chipLabel =
  "flex min-h-tap-lg min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 py-2 leading-tight font-bold select-none";
export const chip =
  "group/chip flex items-stretch overflow-hidden rounded-control border-2 border-border-field bg-surface-raised transition-colors duration-(--duration-fast) ease-standard hover:border-border-strong has-checked:border-border-strong has-checked:bg-surface-inverse has-checked:text-ink-inverse has-[input[type=checkbox]:focus-visible]:outline-3 has-[input[type=checkbox]:focus-visible]:outline-offset-2 has-[input[type=checkbox]:focus-visible]:outline-focus";
/** A chip held while its other side holds something: off, not disabled, so the keyboard still reaches it and hears why. */
const heldChip =
  "cursor-not-allowed border-border-subtle bg-surface-sunken text-ink-muted hover:border-border-subtle";

/** A step's «none» checkbox (F2-H3): it excludes the rest of its part both ways; while that part holds something it is held, with the line saying why. */
export function NoneChoice({
  name,
  label,
  defaultChecked,
  held,
  heldNote,
  problem,
  missing = false,
  holds,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
  // While the part holds something: the line says how to free it, before the scripts too, so they move nothing (F2-J5).
  held: boolean;
  heldNote: string;
  problem?: string;
  // The step's own rule refused the step: marked a moment with the step's content (docs/forms.md).
  missing?: boolean;
  // Read at the click, from the fields: whether the part holds something now.
  holds: () => boolean;
}) {
  const id = useId();
  const stops = useHydrated() && held;
  // Both chosen before the scripts: the refusal alone says it.
  const noted = held && !problem;
  return (
    <div className="grid gap-1.5">
      <div
        data-step-missing={missing || undefined}
        className={cn(chip, stops && heldChip)}
      >
        <label
          className={cn(
            chipLabel,
            "justify-center",
            stops && "cursor-not-allowed",
          )}
        >
          <input
            type="checkbox"
            name={name}
            value="1"
            defaultChecked={defaultChecked}
            aria-disabled={stops || undefined}
            aria-invalid={problem ? true : undefined}
            aria-describedby={
              [noted && `${id}-nota`, problem && `${id}-error`]
                .filter(Boolean)
                .join(" ") || undefined
            }
            // Held from being chosen only: taking it off always goes through.
            onClick={(e) =>
              e.currentTarget.checked && holds() && e.preventDefault()
            }
            className="sr-only"
          />
          <span aria-hidden="true" className={box}>
            <Check weight="bold" className={tick} />
          </span>
          {label}
        </label>
      </div>
      {noted && (
        <p id={`${id}-nota`} className="text-app-label text-ink-muted">
          {heldNote}
        </p>
      )}
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
    </div>
  );
}
