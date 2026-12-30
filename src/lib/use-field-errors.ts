"use client";

import { useState, type ClipboardEvent, type FormEvent } from "react";
import type { ActionResult, FieldErrors } from "@/shared/result";

// A field's error goes as soon as the field changes (docs/forms.md, "Errors that go away"); `linked` names the fields a change also clears, `whole` a problem any change settles.

type State = ActionResult<unknown> | null;
type Linked = Partial<Record<string, readonly string[]>>;

/** For an onPaste: a paste past a plain field's maxLength is refused whole, with its problem, never cut (docs/forms.md, "Limits"). */
export function pasteGuard(onProblem: (field: string, text: string) => void) {
  return (e: ClipboardEvent<HTMLElement>) => {
    const f = e.target;
    if (e.defaultPrevented) return;
    if (!(f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement))
      return;
    // A masked field shapes its own paste, which may hold spaces and a country code.
    if (!f.name || f.maxLength <= 0 || f.hasAttribute("data-masked")) return;
    const raw = e.clipboardData.getData("text/plain");
    const text =
      f instanceof HTMLTextAreaElement
        ? raw.replace(/\r\n?/g, "\n")
        : raw.replace(/[\r\n]/g, "");
    const start = f.selectionStart ?? f.value.length;
    const end = f.selectionEnd ?? f.value.length;
    if (f.value.length - (end - start) + text.length <= f.maxLength) return;
    e.preventDefault();
    onProblem(
      f.name,
      `Lo que pegó no cabe: aquí caben hasta ${f.maxLength} caracteres.`,
    );
  };
}

/** The name of the field a form's event comes from, empty where it has none. */
export function fieldOf(e: FormEvent<HTMLFormElement>) {
  const { name } = e.target as { name?: unknown };
  return typeof name === "string" ? name : "";
}

export function useFieldErrors(
  state: State,
  linked: Linked | ((field: string) => readonly string[]) = {},
  whole?: string,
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
    const also =
      typeof linked === "function" ? linked(field) : (linked[field] ?? []);
    const gone = [field, ...also, ...(whole ? [whole] : [])];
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
    const name = fieldOf(e);
    if (name) clear(name);
    else if (whole) clear(whole);
  };
  const setProblem = (field: string, text: string | null) =>
    setOwn((o) => ({ ...o, [field]: text ?? undefined }));
  const onPaste = pasteGuard(setProblem);
  return { errors, onChange, onPaste, setProblem, clear };
}
