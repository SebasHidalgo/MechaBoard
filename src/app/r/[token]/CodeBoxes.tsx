"use client";

import { use, useCallback, useState } from "react";
import { useFormStatus } from "react-dom";
import { CodeField } from "@/components/ui/code-field";
import { FormAnswer } from "./PageForm";

// The sign-in's six boxes in one of the link's forms (F2-J5): the sixth digit sends it; each answer brings new, empty ones by their `key`.
export function CodeBoxes({
  lead,
  sends,
  error,
  focus,
}: {
  lead: string;
  // What the sixth digit does here.
  sends: string;
  error?: string;
  focus: boolean;
}) {
  const { pending } = useFormStatus();
  const answer = use(FormAnswer);
  const [code, setCode] = useState({ for: answer, digits: "" });
  // A failure said in place empties the field: the boxes too, as the sign-in's.
  if (code.for !== answer) setCode({ for: answer, digits: "" });
  const adopt = useCallback(
    (digits: string) =>
      setCode((c) => (c.digits === digits ? c : { ...c, digits })),
    [],
  );
  // The problem of the code before, until another is typed.
  const [typed, setTyped] = useState(false);
  return (
    <CodeField
      label="Código de 6 números"
      lead={lead}
      hint="Puede pegarlo completo."
      sends={sends}
      digits={code.digits}
      error={typed ? undefined : error}
      focus={focus}
      onAdopt={adopt}
      onDigits={(value, input) => {
        adopt(value);
        setTyped(true);
        if (value.length === 6 && !pending) input.form?.requestSubmit();
      }}
    />
  );
}
