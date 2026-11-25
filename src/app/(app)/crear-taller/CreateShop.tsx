"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createShop, type ShopState } from "../actions";

const FIELDS = [
  { name: "name", label: "Nombre del taller", autoComplete: "organization" },
  { name: "canton", label: "Cantón", autoComplete: "address-level2" },
  {
    name: "phone",
    label: "Teléfono del taller",
    hint: "8 dígitos, fijo o celular",
    autoComplete: "tel",
    type: "tel",
    inputMode: "tel",
  },
] as const;

export function CreateShop() {
  const [state, action, pending] = useActionState<ShopState, FormData>(
    createShop,
    {},
  );
  // A field's error clears as soon as the person corrects it; a new answer brings fresh errors.
  const [fixed, setFixed] = useState<{ for: ShopState; names: string[] }>({
    for: state,
    names: [],
  });
  if (fixed.for !== state) setFixed({ for: state, names: [] });
  return (
    <form
      action={action}
      className="mt-8 grid gap-4"
      noValidate
      onInput={(e) => {
        const name = (e.target as HTMLInputElement).name;
        if (state.errors?.[name as keyof NonNullable<ShopState["errors"]>])
          setFixed((f) => ({ ...f, names: [...f.names, name] }));
      }}
    >
      {FIELDS.map((f) => {
        const error = fixed.names.includes(f.name)
          ? undefined
          : state.errors?.[f.name];
        return (
          <div key={f.name} className="grid gap-1.5">
            <Label htmlFor={f.name}>
              {f.label}
              {"hint" in f && (
                <span className="font-normal text-ink-muted">({f.hint})</span>
              )}
            </Label>
            <Input
              id={f.name}
              name={f.name}
              autoComplete={f.autoComplete}
              type={"type" in f ? f.type : "text"}
              // React resets the form after the action; this keeps what was typed.
              defaultValue={state.values?.[f.name]}
              inputMode={"inputMode" in f ? f.inputMode : undefined}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${f.name}-error` : undefined}
            />
            {error && (
              <p
                id={`${f.name}-error`}
                className="text-app-label font-semibold text-danger"
              >
                {error}
              </p>
            )}
          </div>
        );
      })}
      <Button type="submit" variant="ink" size="lg" disabled={pending}>
        {pending ? "Creando…" : "Crear taller"}
      </Button>
    </form>
  );
}
