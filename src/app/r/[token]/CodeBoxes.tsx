"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { CodeField } from "@/components/ui/code-field";

// The sign-in's six boxes in one of the link's forms (F2-J5): the sixth digit sends it; each answer brings new, empty ones by their `key`.
export function CodeBoxes({
  lead,
  error,
  focus,
}: {
  lead: string;
  error?: string;
  focus: boolean;
}) {
  const { pending } = useFormStatus();
  const [digits, setDigits] = useState("");
  // The problem of the code before, until another is typed.
  const [typed, setTyped] = useState(false);
  return (
    <CodeField
      label="Código de 6 números"
      lead={lead}
      hint="Puede pegarlo completo."
      digits={digits}
      error={typed ? undefined : error}
      focus={focus}
      onAdopt={setDigits}
      onDigits={(value, input) => {
        setDigits(value);
        setTyped(true);
        if (value.length === 6 && !pending) input.form?.requestSubmit();
      }}
    />
  );
}
