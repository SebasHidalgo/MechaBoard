"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// A link page's button, busy while its form travels; before the scripts, a plain submit.
export function SubmitButton({
  children,
  variant = "primary",
  className,
}: {
  children: React.ReactNode;
  variant?: "primary" | "outline";
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="lg"
      variant={variant}
      disabled={pending}
      aria-busy={pending || undefined}
      className={cn("w-full sm:w-auto sm:justify-self-start", className)}
    >
      {pending ? "Enviando…" : children}
    </Button>
  );
}
