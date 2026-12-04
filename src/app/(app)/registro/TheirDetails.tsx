"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { brand } from "@/lib/brand";
import { staleSafe } from "@/lib/stale-action";
import { AuthFrame } from "../AuthFrame";
import { RoleFormChoice } from "../RoleFormChoice";
import { SignOutButton } from "../SignOutButton";
import { Steps } from "./Steps";
import { saveRegistrationName } from "./actions";

// Sus datos: the name the invitation brought, to keep or correct; the board's staff tag fills in.
export function TheirDetails({
  formToken,
  token,
  next,
  suggested,
  email,
}: {
  formToken: string;
  token: string | null;
  next: string | null;
  suggested: string;
  email: string;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(saveRegistrationName),
    null,
  );
  const failed = state?.ok === false ? state : null;
  const nameError = failed?.fieldErrors?.name;
  const refused = refusalToast(state, ["name"]);
  const [name, setName] = useState(suggested);
  return (
    <AuthFrame
      scene={{ step: "nombre", name }}
      title="Sus datos"
      lead={
        <>
          <p>
            Así va a aparecer en {brand.name}. Lo puede cambiar después, en su
            perfil.
          </p>
          <Steps labels={["Entrar", "Sus datos", "Su taller"]} current={1} />
        </>
      }
    >
      {refused ? (
        <AnswerToast {...refused} id="registro" stamp={state} />
      ) : (
        failed && <ToastGone id="registro" stamp={state} />
      )}
      <form action={action} className="grid gap-4">
        <input type="hidden" name="formToken" value={formToken} />
        {token && <input type="hidden" name="token" value={token} />}
        {next && <input type="hidden" name="next" value={next} />}
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre y apellido</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            defaultValue={failed?.values?.name ?? suggested}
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
      <p className="mt-4 text-app-label break-all text-ink-muted">
        Entró como {email}.
      </p>
      <SignOutButton />
    </AuthFrame>
  );
}
