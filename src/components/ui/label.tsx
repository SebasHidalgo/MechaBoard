"use client";

import { Label as LabelPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

function Label({
  className,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-app-label font-bold text-ink select-none peer-disabled:cursor-not-allowed peer-disabled:text-ink-muted",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
