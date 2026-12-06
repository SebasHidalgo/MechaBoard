"use client";

import { Check } from "@phosphor-icons/react/dist/ssr";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

// 26px box, 44px hit area via the ::before inset; checked is ink, like a ticked box on paper.
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-plate border-2 border-border-strong bg-surface-raised text-ink-inverse transition-colors duration-(--duration-fast) ease-standard before:absolute before:-inset-2.25 before:content-[''] hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-sunken aria-invalid:border-danger aria-invalid:bg-danger-soft data-[state=checked]:border-border-strong data-[state=checked]:bg-surface-inverse",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator">
        <Check className="size-4.5" weight="bold" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
