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
  // React writes a filled textarea's text over what was typed as it takes over; read once, as the page arrived (docs/forms.md, "Before the scripts").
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
