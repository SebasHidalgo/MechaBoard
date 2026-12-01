"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthFrame } from "../../AuthFrame";
import { RoleFormChoice } from "../../RoleFormChoice";
import { SignOutButton } from "../../SignOutButton";
import { saveName } from "../../actions";
import { brand } from "@/lib/brand";

// First sign-in: the board's blank name tag fills in as the person types.
export function NameForm({
  formToken,
  next,
}: {
  formToken: string;
  next: string;
}) {
  // Only the board's tag; the field keeps its own value.
  const [name, setName] = useState("");
  // Only a refusal comes back: a saved name moves on.
  const [state, action, pending] = useActionState(staleSafe(saveName), null);
  const failed = state?.ok === false ? state : null;
  const nameError = failed?.fieldErrors?.name;
  const roleError = failed?.fieldErrors?.roleForm;
  const refused = refusalToast(state, ["name", "roleForm"]);
  return (
    <AuthFrame
      scene={{ step: "nombre", name }}
      eyebrow="Primera vez · su nombre"
      title="¿Cómo se llama?"
      lead={<p>Así va a aparecer en {brand.name}.</p>}
    >
      {refused && <AnswerToast {...refused} id="nombre" stamp={state} />}
      <form action={action} className="grid gap-4">
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre y apellido</Label>
          <Input
            id="name"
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
            aria-describedby={nameError ? "name-error" : undefined}
          />
          {nameError && (
            <p
              id="name-error"
              className="text-app-label font-semibold text-danger"
            >
              {nameError}
            </p>
          )}
        </div>
        <RoleFormChoice
          options={["Dueño, Mecánico", "Dueña, Mecánica"]}
          defaultValue={failed?.values?.roleForm}
          disabled={pending}
          legend="¿Cómo se lee su rol? (opcional)"
          hint="Puede dejarlo para después, en su perfil."
        />
        {roleError && (
          <p className="text-app-label font-semibold text-danger">
            {roleError}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          Seguir
        </Button>
      </form>
      <SignOutButton />
    </AuthFrame>
  );
}
