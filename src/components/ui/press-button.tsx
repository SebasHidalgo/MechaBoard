"use client";

import {
  type ComponentProps,
  type MouseEvent,
  useLayoutEffect,
  useRef,
} from "react";
import { returnFocus, sectionsOf } from "@/lib/return-focus";
import { cn } from "@/lib/utils";

// Enter in a field presses the form's button: the person is still at the field.
const enteredIn = (e: MouseEvent<HTMLButtonElement>) => {
  const at = document.activeElement;
  return e.detail === 0 &&
    at instanceof HTMLInputElement &&
    at.form === e.currentTarget.form
    ? at
    : null;
};

/** `Button` with `pending`: held while it waits for its answer, never disabled, which would lose the keyboard's focus; if it leaves with the answer, the focus goes to its section's heading (docs/design-system.md, "Confirmations and feedback"). */
export function PressButton({
  pending,
  onClick,
  className,
  "aria-disabled": off,
  ...props
}: ComponentProps<"button"> & { pending: boolean }) {
  const entered = useRef<{ field: HTMLElement; button: HTMLElement } | null>(
    null,
  );
  // A form that waits holds its fields too, and one held loses the focus: it waits at the button, and goes back.
  useLayoutEffect(() => {
    if (!entered.current) return;
    const { field, button } = entered.current;
    if (pending) {
      if (field.matches(":disabled"))
        returnFocus(button, sectionsOf(button), { preventScroll: true });
      return;
    }
    entered.current = null;
    if (document.activeElement === button && field.isConnected)
      field.focus({ preventScroll: true });
  }, [pending]);
  return (
    <button
      data-slot="button"
      {...props}
      aria-disabled={pending || off || undefined}
      aria-busy={pending || undefined}
      className={cn(
        "aria-disabled:cursor-progress aria-disabled:border-border-subtle aria-disabled:bg-surface-sunken aria-disabled:text-ink-muted aria-disabled:no-underline aria-disabled:shadow-none",
        className,
      )}
      onClick={(e) => {
        if (pending) return e.preventDefault();
        const button = e.currentTarget;
        const field = enteredIn(e);
        entered.current = field && { field, button };
        if (!field) returnFocus(button, sectionsOf(button));
        onClick?.(e);
      }}
    />
  );
}
