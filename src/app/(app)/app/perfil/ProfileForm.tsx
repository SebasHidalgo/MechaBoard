"use client";

import { CircleCheck } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleFormChoice } from "../../RoleFormChoice";
import { saveProfileAction, type ProfileState } from "./actions";

export function ProfileForm({
  initial,
  options,
  roleLabel,
}: {
  initial: { name: string; phone: string; roleForm: string };
  options: [string, string] | null;
  roleLabel: string;
}) {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(
    saveProfileAction,
    {},
  );
  const v = state.values ?? initial;
  return (
    <form action={submit} className="grid gap-5">
      <fieldset disabled={pending} className="grid gap-5">
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre y apellido</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            defaultValue={v.name}
            required
            minLength={2}
            maxLength={120}
            aria-invalid={state.errors?.name ? true : undefined}
            aria-describedby={state.errors?.name ? "name-error" : undefined}
          />
          <FieldError id="name-error" text={state.errors?.name} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="phone">
            Teléfono
            <span className="font-normal text-ink-muted">
              (8 dígitos, opcional)
            </span>
          </Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            defaultValue={v.phone}
            aria-invalid={state.errors?.phone ? true : undefined}
            aria-describedby={state.errors?.phone ? "phone-error" : undefined}
          />
          <FieldError id="phone-error" text={state.errors?.phone} />
        </div>
        {options ? (
          <RoleFormChoice
            options={options}
            defaultValue={v.roleForm}
            legend="¿Cómo se lee su rol?"
            hint="Así aparece su rol en el taller. Nadie lo decide por usted."
          />
        ) : (
          <div className="grid gap-1">
            {/* The stored choice stays as it is: it still applies in the person's other shops. */}
            <input type="hidden" name="roleForm" value={v.roleForm} />
            <p className="text-app-label font-semibold">Su rol</p>
            <p className="font-bold">{roleLabel}</p>
            <p className="text-app-label text-ink-muted">
              Se lee igual para todas las personas.
            </p>
          </div>
        )}
        <FieldError id="form-error" text={state.errors?.form} />
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </Button>
        {state.saved && !pending && (
          <p role="status" className="flex items-center gap-2 font-semibold">
            <CircleCheck
              aria-hidden="true"
              strokeWidth={2.5}
              className="size-5 text-success"
            />
            Cambios guardados
          </p>
        )}
      </div>
    </form>
  );
}

function FieldError({ id, text }: { id: string; text?: string }) {
  if (!text) return null;
  return (
    <p id={id} className="text-app-label font-semibold text-danger">
      {text}
    </p>
  );
}
