"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fieldClass } from "./field";

// Typed before the scripts arrived: read while React takes the page over, never from a page the router keeps.
const typedBefore = (id: string | undefined) => {
  const el = id ? document.getElementById(id) : null;
  return el instanceof HTMLTextAreaElement ? el.value : null;
};

function Textarea({
  className,
  ref,
  ...props
}: React.ComponentProps<"textarea">) {
  const live = useHydrated();
  // React writes a filled textarea's own text over what was typed as it takes it over (docs/forms.md, "Before the scripts").
  const [typed] = useState(() =>
    live || typeof document === "undefined" ? null : typedBefore(props.id),
  );
  const own = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el || typed === null || el.value === typed) return;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(el, typed);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, [typed]);
  return (
    <textarea
      data-slot="textarea"
      ref={(el) => {
        own.current = el;
        if (typeof ref === "function") return ref(el);
        if (ref) ref.current = el;
      }}
      className={cn(fieldClass, "min-h-28 py-3 leading-snug", className)}
      {...props}
    />
  );
}

export { Textarea };
