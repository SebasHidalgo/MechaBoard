"use client";

import { useActionState } from "react";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { Button } from "@/components/ui/button";
import { staleSafe } from "@/lib/stale-action";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleFormChoice } from "../../RoleFormChoice";
import { saveProfileAction } from "./actions";

export function ProfileForm({
  initial,
  options,
  roleLabel,
}: {
  initial: { name: string; phone: string; roleForm: string };
  options: [string, string] | null;
  roleLabel: string;
}) {
  const [state, submit, pending] = useActionState(
    staleSafe(saveProfileAction),
    null,
  );
  // After a refusal the fields show what was sent; otherwise what is saved.
  const sent = state?.ok === false ? state.values : undefined;
  const v = {
    name: sent?.name ?? initial.name,
    phone: sent?.phone ?? initial.phone,
    roleForm: sent?.roleForm ?? initial.roleForm,
  };
  const errors = state?.ok === false ? (state.fieldErrors ?? {}) : {};
  // The role's choice is a field only while it shows; then everything else is a toast.
  const refused = refusalToast(
    state,
    options ? ["name", "phone", "roleForm"] : ["name", "phone"],
  );
  return (
    // Posts the action itself (docs/tenancy.md): it works before the page's scripts arrive.
    <form action={submit} className="grid gap-5">
      {state?.ok && (
        <AnswerToast
          variant="success"
          text="Cambios guardados."
          id="perfil"
          stamp={state}
        />
      )}
      {refused ? (
        <AnswerToast {...refused} id="perfil" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="perfil" stamp={state} />
      )}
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
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "name-error" : undefined}
          />
          <FieldError id="name-error" text={errors.name} />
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
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={errors.phone ? "phone-error" : undefined}
          />
          <FieldError id="phone-error" text={errors.phone} />
        </div>
        {options ? (
          <RoleFormChoice
            options={options}
            defaultValue={v.roleForm}
            legend="¿Cómo escribimos su puesto?"
            hint="Así aparece en el taller. Lo elige usted."
            error={errors.roleForm}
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
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          className="w-full sm:w-auto"
        >
          {pending ? "Guardando…" : "Guardar"}
        </Button>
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
