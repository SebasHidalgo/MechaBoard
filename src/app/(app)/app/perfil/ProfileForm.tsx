"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useKept } from "@/components/kept-form";
import { useSavedElsewhere } from "@/components/saved-elsewhere";
import { MaskedInput } from "@/components/ui/masked-input";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import { profileParts, type ProfileFormValues } from "@/lib/form-parts";
import { FieldError } from "@/components/ui/field-error";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoleFormChoice } from "../../RoleFormChoice";
import { saveProfileAction } from "./actions";

const PHONE = { kind: "phone", world: false } as const;

export function ProfileForm({
  initial,
  revision,
  me,
  options,
  roleLabel,
}: {
  initial: ProfileFormValues;
  revision?: number;
  me: string;
  options: [string, string] | null;
  roleLabel: string;
}) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const { answer, saved } = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(saveProfileAction),
    answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(state);
  useEffect(() => {
    if (state?.ok) saved();
  }, [state, saved]);
  const form = useRef<HTMLFormElement>(null);
  // Only this person saves it: another save is another tab of theirs.
  const elsewhere = useSavedElsewhere({
    form,
    parts: profileParts(options),
    what: "su perfil",
    now: { values: initial, revision, by: { id: me, name: null } },
    me,
    page: "/app/perfil",
    state,
    pending,
    toastId: "perfil",
  });
  // The role's choice is a field only while it shows; then everything else is a toast.
  const fields = options
    ? (["name", "phone", "roleForm"] as const)
    : (["name", "phone"] as const);
  // After a refusal the fields show what was sent; otherwise what is saved.
  const v = asSent(elsewhere.drawn, elsewhere.sent, fields);
  const refused = elsewhere.said ? null : refusalToast(state, fields);
  return (
    // Posts the action itself (docs/tenancy.md): it works before the page's scripts arrive.
    <form
      ref={form}
      action={submit}
      onInput={onChange}
      onPaste={onPaste}
      onChange={onChange}
      className="grid gap-5"
    >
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
      {elsewhere.hidden}
      {elsewhere.comparison}
      <fieldset disabled={pending} className="grid gap-5">
        <div className="grid gap-1.5">
          <Label htmlFor={id("name")}>Nombre y apellido</Label>
          <Input
            id={id("name")}
            name="name"
            autoComplete="name"
            defaultValue={v.name}
            required
            minLength={2}
            maxLength={120}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? id("name-error") : undefined}
          />
          {errors.name && (
            <FieldError id={id("name-error")}>{errors.name}</FieldError>
          )}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={id("phone")}>
            Teléfono
            <span className="font-normal text-ink-muted">
              (8 dígitos, opcional)
            </span>
          </Label>
          <MaskedInput
            id={id("phone")}
            name="phone"
            format={PHONE}
            placeholder="Ej.: 8888-1234"
            autoComplete="tel"
            defaultValue={v.phone}
            onProblem={(p) => setProblem("phone", p)}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={errors.phone ? id("phone-error") : undefined}
          />
          {errors.phone && (
            <FieldError id={id("phone-error")}>{errors.phone}</FieldError>
          )}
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
          pending={pending}
          className="w-full sm:w-auto"
        >
          {pending ? "Guardando…" : "Guardar"}
        </Button>
      </div>
      {elsewhere.notice}
    </form>
  );
}
