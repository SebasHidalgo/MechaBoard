"use client";

import { useEffect, useRef } from "react";
import { RegionTitle } from "@/components/ui/region";

// The step's title; reached from another step, it takes the focus, so a screen reader starts there (F2-F4, as the prototype).
export function StepTitle({
  at,
  children,
}: {
  // The draft and the step: a new one moves the focus.
  at: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const first = useRef(at);
  useEffect(() => {
    if (first.current === at) return;
    first.current = "";
    ref.current?.focus({ preventScroll: true });
  }, [at]);
  return (
    <RegionTitle
      ref={ref}
      tabIndex={-1}
      data-step-title
      className="font-display text-app-title font-extrabold text-balance outline-none sm:text-app-hero"
    >
      {children}
    </RegionTitle>
  );
}
