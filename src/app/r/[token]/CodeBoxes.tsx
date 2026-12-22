"use client";

import { use, useCallback, useState } from "react";
import { useFormStatus } from "react-dom";
import { CodeField } from "@/components/ui/code-field";
import { FormAnswer } from "./PageForm";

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

/** «Recordar este dispositivo»'s box: what React empties after a failure comes back as the person left it. */
export function RememberBox({
  checked,
  ...box
}: Omit<React.ComponentProps<"input">, "type" | "defaultChecked"> & {
  checked: boolean;
}) {
  const [on, setOn] = useState(checked);
  // Ticked before the scripts ran.
  const adopt = useCallback((input: HTMLInputElement | null) => {
    if (input) setOn(input.checked);
  }, []);
  return (
    <input
      {...box}
      ref={adopt}
      type="checkbox"
      defaultChecked={on}
      onChange={(e) => setOn(e.currentTarget.checked)}
    />
  );
}
