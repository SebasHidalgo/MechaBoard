"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { RoleFormChoice } from "../RoleFormChoice";
import { acceptPendingAction } from "./actions";

// A team invitation found by the person's address: their name first when they have none yet.
export function JoinShop({
  formToken,
  invitation,
  next,
  askName,
  options,
}: {
  formToken: string;
  invitation: string;
  next: string | null;
  askName: boolean;
  // The invited role's two forms; Recepción has one, nothing to choose.
  options: [string, string] | null;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(acceptPendingAction),
    null,
  );
  const failed = state?.ok === false ? state : null;
  const nameError = failed?.fieldErrors?.name;
  const refused = refusalToast(state, ["name"]);
  return (
    <>
      {refused ? (
        <AnswerToast {...refused} id="sin-taller" stamp={state} />
      ) : (
        failed && <ToastGone id="sin-taller" stamp={state} />
      )}
      <form action={action} className="grid gap-4">
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="invitation" value={invitation} />
        {next && <input type="hidden" name="next" value={next} />}
        {askName && (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="name">Nombre y apellido</Label>
              <Input
                id="name"
                name="name"
                autoComplete="name"
                defaultValue={failed?.values?.name}
                disabled={pending}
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
            {options && (
              <RoleFormChoice
                options={options}
                defaultValue={failed?.values?.roleForm}
                disabled={pending}
                legend="¿Cómo escribimos su puesto? (opcional)"
                hint="Puede dejarlo para después, en su perfil."
              />
            )}
          </>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Entrando…" : "Aceptar y entrar"}
        </Button>
      </form>
    </>
  );
}
