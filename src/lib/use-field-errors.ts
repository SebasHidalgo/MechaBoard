"use client";

import { useState, type FormEvent } from "react";
import type { ActionResult, FieldErrors } from "@/shared/result";

// A field's error goes as soon as the field changes (docs/forms.md, "Errors that go away"); `linked` names the fields a change also clears.

type State = ActionResult<unknown> | null;

export function useFieldErrors(
  state: State,
  linked: Partial<Record<string, readonly string[]>> = {},
) {
  // The fields changed since this answer, and the form's own problems (a paste too long, a live check).
  const [changed, setChanged] = useState<{ answer: State; names: string[] }>({
    answer: state,
    names: [],
  });
  const [own, setOwn] = useState<FieldErrors>({});
  const names = changed.answer === state ? changed.names : [];
  const errors: FieldErrors = {};
  if (state?.ok === false)
    for (const [field, text] of Object.entries(state.fieldErrors ?? {}))
      if (text && !names.includes(field)) errors[field] = text;
  for (const [field, text] of Object.entries(own))
    if (text) errors[field] = text;

  const clear = (field: string) => {
    const gone = [field, ...(linked[field] ?? [])];
    setChanged((c) => ({
      answer: state,
      names: [...(c.answer === state ? c.names : []), ...gone],
    }));
    setOwn((o) =>
      Object.fromEntries(Object.entries(o).filter(([f]) => !gone.includes(f))),
    );
  };
  // For the form's onInput and onChange: the field that changed.
  const onChange = (e: FormEvent<HTMLFormElement>) => {
    const name = (e.target as { name?: unknown }).name;
    if (typeof name === "string" && name) clear(name);
  };
  const setProblem = (field: string, text: string | null) =>
    setOwn((o) => ({ ...o, [field]: text ?? undefined }));
  return { errors, onChange, setProblem, clear };
}
