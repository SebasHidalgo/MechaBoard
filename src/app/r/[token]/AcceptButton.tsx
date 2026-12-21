"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

// «Acepto», busy while its form travels; before the scripts, a plain submit.
export function AcceptButton() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="lg"
      disabled={pending}
      aria-busy={pending || undefined}
      className="w-full sm:w-auto sm:justify-self-start"
    >
      {pending ? "Enviando…" : "Acepto"}
    </Button>
  );
}
