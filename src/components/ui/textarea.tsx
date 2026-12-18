"use client";

import { useLayoutEffect, useState } from "react";
import { firstValue } from "@/lib/first-value";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fieldClass } from "./field";

// Typed before the scripts arrived: read while React takes the page over, never from a page the router keeps; a second try reads the first.
const typedBefore = (id: string | undefined) => {
  const el = id ? document.getElementById(id) : null;
  return el instanceof HTMLTextAreaElement ? firstValue(el) : null;
};

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  const live = useHydrated();
  // React writes a filled textarea's own text over what was typed as it takes it over (docs/forms.md, "Before the scripts").
  const [typed] = useState(() =>
    live || typeof document === "undefined" ? null : typedBefore(props.id),
  );
  const id = props.id;
  useLayoutEffect(() => {
    const el = id ? document.getElementById(id) : null;
    if (!(el instanceof HTMLTextAreaElement)) return;
    if (typed === null || el.value === typed) return;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(el, typed);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, [id, typed]);
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldClass, "min-h-28 py-3 leading-snug", className)}
      {...props}
    />
  );
}

export { Textarea };
