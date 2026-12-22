"use client";

import { useActionState, useId, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthFrame } from "../../AuthFrame";
import { RoleFormChoice } from "../../RoleFormChoice";
import { SignOutButton } from "../../SignOutButton";
import { saveName } from "../../actions";
import { brand } from "@/lib/brand";
import { FieldError } from "@/components/ui/field-error";

// First sign-in: the scene's «Con <name>.» fills in as the person types.
export function NameForm({
  formToken,
  next,
}: {
  formToken: string;
  next: string;
}) {
  // Only the scene's answer; the field keeps its own value.
  const id = useId();
  const [name, setName] = useState("");
  // Only a refusal comes back: a saved name moves on.
  const [state, action, pending] = useActionState(
    staleSafe(saveName),
    useKept().answer,
  );
  const failed = state?.ok === false ? state : null;
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const nameError = errors.name;
  // A role form the server cannot read is simply not saved (saveName), so it never refuses one.
  const refused = refusalToast(state, ["name"]);
  return (
    <AuthFrame
      scene={{ step: "nombre", name }}
      title="¿Cómo se llama?"
      lead={<p>Así va a aparecer en {brand.name}.</p>}
    >
      {refused ? (
        <AnswerToast {...refused} id="nombre" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="nombre" stamp={state} />
      )}
      <form
        action={action}
        onInput={onChange}
        onPaste={onPaste}
        onChange={onChange}
        className="grid gap-4"
      >
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor={id}>Nombre y apellido</Label>
          <Input
            id={id}
            name="name"
            autoComplete="name"
            defaultValue={failed?.values?.name}
            // While it is on its way: a refusal fills the field again with what was sent.
            disabled={pending}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={120}
            className="h-14"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${id}-error` : undefined}
          />
          {nameError && <FieldError id={`${id}-error`}>{nameError}</FieldError>}
        </div>
        <RoleFormChoice
          options={["Dueño · Mecánico", "Dueña · Mecánica"]}
          defaultValue={failed?.values?.roleForm}
          disabled={pending}
          legend="¿Cómo escribimos su puesto? (opcional)"
          hint="Puede dejarlo para después, en su perfil."
        />
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          Seguir
        </Button>
      </form>
      <SignOutButton />
    </AuthFrame>
  );
}
