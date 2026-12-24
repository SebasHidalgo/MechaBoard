"use client";

import type { ComponentProps, MouseEvent } from "react";
import { returnFocus, sectionsOf } from "@/lib/return-focus";
import { cn } from "@/lib/utils";
import { Button } from "./button";

// Enter in a field presses the form's button: the person is still at the field.
const byEnter = (e: MouseEvent<HTMLButtonElement>) => {
  const at = document.activeElement;
  return (
    e.detail === 0 &&
    at instanceof HTMLInputElement &&
    at.form === e.currentTarget.form
  );
};

/** A button that answers in place: held while it waits, never disabled, which would lose the keyboard's focus; if it leaves with the answer, the focus goes to its section's heading (docs/design-system.md, "Confirmations and feedback"). */
export function PressButton({
  pending,
  onClick,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "asChild" | "disabled"> & {
  pending: boolean;
}) {
  return (
    <Button
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      className={cn(
        "aria-disabled:cursor-progress aria-disabled:border-border-subtle aria-disabled:bg-surface-sunken aria-disabled:text-ink-muted aria-disabled:shadow-none",
        className,
      )}
      onClick={(e) => {
        if (pending) return e.preventDefault();
        if (!byEnter(e))
          returnFocus(e.currentTarget, sectionsOf(e.currentTarget));
        onClick?.(e);
      }}
      {...props}
    />
  );
}
