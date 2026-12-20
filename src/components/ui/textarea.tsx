"use client";

import { useLayoutEffect, useState } from "react";
import { hold, holdable, release } from "@/lib/held-field";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fieldClass } from "./field";

const fieldOf = (id: string) => {
  const el = document.getElementById(id);
  return el instanceof HTMLTextAreaElement ? el : null;
};

// An id finds the field the server drew before React holds it: every text area has one.
function Textarea({
  className,
  id,
  ...props
}: React.ComponentProps<"textarea"> & { id: string }) {
  const live = useHydrated();
  // React writes a filled text area's saved text over what was typed as it takes the page over; held from here until its commit, that write never lands (docs/forms.md, "Before the scripts").
  useState(() => {
    if (live || typeof document === "undefined") return;
    const el = fieldOf(id);
    if (!el) return;
    holdable(HTMLTextAreaElement.prototype);
    hold(el);
  });
  useLayoutEffect(() => {
    const el = fieldOf(id);
    if (el) release(el);
  }, [id]);
  return (
    <textarea
      data-slot="textarea"
      id={id}
      className={cn(fieldClass, "min-h-28 py-3 leading-snug", className)}
      {...props}
    />
  );
}

export { Textarea };
