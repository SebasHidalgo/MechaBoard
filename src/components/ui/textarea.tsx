"use client";

import { useLayoutEffect, useState } from "react";
import { firstValue, typedBack } from "@/lib/first-value";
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
  // Read once, as the page arrived: a later saved text (a refusal's, a newer save's) is the form's own.
  const [first] = useState(() => ({
    typed:
      live || typeof document === "undefined" ? null : typedBefore(props.id),
    saved: String(props.defaultValue ?? props.value ?? ""),
  }));
  const id = props.id;
  useLayoutEffect(() => {
    const el = id ? document.getElementById(id) : null;
    if (!(el instanceof HTMLTextAreaElement)) return;
    // Typing while React took the page over is newer than the first read: it stays.
    const back = typedBack(first.typed, el.value, first.saved);
    if (back === null) return;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(el, back);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, [id, first]);
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldClass, "min-h-28 py-3 leading-snug", className)}
      {...props}
    />
  );
}

export { Textarea };
