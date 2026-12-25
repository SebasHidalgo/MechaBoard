"use client";

import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

/** «Ver cambios», in the notice that someone else saved: its room is kept before the scripts, or its arrival would move the save button from under a tap (docs/forms.md, "Before the scripts"). */
export function SeeChanges({
  disabled = false,
  onOpen,
}: {
  disabled?: boolean;
  onOpen: () => void;
}) {
  const live = useHydrated();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      // The field keeps the focus: its problem, said as it is left, would move this button from under the tap.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onOpen}
      className={cn(!live && "invisible noscript:hidden")}
    >
      Ver cambios
    </Button>
  );
}
