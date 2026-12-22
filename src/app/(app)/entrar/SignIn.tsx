"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useKept } from "@/components/kept-form";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { brand } from "@/lib/brand";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthFrame } from "../AuthFrame";
import { GoogleSignIn } from "../GoogleSignIn";
import { requestCode } from "../actions";
import { FieldError } from "@/components/ui/field-error";

// The email step; the code then opens on its own page (/entrar/codigo).
export function SignIn({
  formToken,
  next,
  googleFailed,
  noAccount,
  noInvitation,
  codeExpired,
}: {
  formToken: string;
  next: string;
  googleFailed: boolean;
  // A Google sign-in found no account of ours: Google's was deleted at once (src/app/auth/callback).
  noAccount: boolean;
  // Auth itself refused a new Google account: no invitation for that address (docs/tenancy.md, "Sign-in codes").
  noInvitation: boolean;
  codeExpired: boolean;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(
    staleSafe(requestCode),
    useKept().answer,
  );
  const failed = state?.ok === false ? state : null;
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const error = errors.email;
  const refused = refusalToast(state, ["email"]);
  const emailField = useRef<HTMLInputElement>(null);
  // Only an invitation's link makes an account here (R2).
  const invited = /^\/(invitacion|registro)\//.test(next);
  useEffect(() => {
    if (error) emailField.current?.focus();
  }, [error]);

  return (
    <AuthFrame
      scene={{ step: "entrar" }}
      title="Entre a su taller"
      lead={
        <p>
          {invited
            ? "Escriba su correo y le mandamos un código. Si es su primera vez, así crea su cuenta."
            : `Escriba el correo con que entra a ${brand.name} y le mandamos un código.`}
        </p>
      }
    >
      {codeExpired && (
        <AnswerToast
          variant="warning"
          text="Su código venció. Escriba su correo y le mandamos otro."
          id="entrar"
          from={["codigo"]}
        />
      )}
      {googleFailed && (
        <AnswerToast
          variant="error"
          text="No pudimos entrar con Google. Intente de nuevo o use su correo."
          id="entrar"
          from={["error"]}
        />
      )}
      {noAccount && (
        <AnswerToast
          variant="warning"
          text={`No encontramos una cuenta de ${brand.name} para este correo. ${brand.name} funciona por invitación: si le invitaron, entre con el enlace de su invitación.`}
          id="entrar"
          from={["error"]}
        />
      )}
      {noInvitation && (
        <AnswerToast
          variant="warning"
          text="No encontramos una invitación para ese correo de Google. Entre con el correo de su invitación, o pida que le inviten a este."
          id="entrar"
          from={["error"]}
        />
      )}
      {refused ? (
        <AnswerToast {...refused} id="entrar" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="entrar" stamp={state} />
      )}
      <form
        action={action}
        onInput={onChange}
        onPaste={onPaste}
        onChange={onChange}
        className="grid gap-4"
        noValidate
      >
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor={id}>Correo</Label>
          <Input
            ref={emailField}
            id={id}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="Ej.: nombre@correo.com"
            className="h-14"
            // React resets the form after the action; this keeps what was typed.
            defaultValue={failed?.values?.email}
            required
            maxLength={254}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
          />
          {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Enviando…" : "Enviarme un código"}
        </Button>
      </form>

      <GoogleSignIn next={next} />
      {!invited && (
        <>
          <p className="mt-6 text-app-label text-ink-muted">
            {brand.name} funciona por invitación. Si le invitaron, entre con el
            enlace de su invitación.
          </p>
          <Button asChild variant="ghost" size="sm" className="mt-1 w-full">
            <Link href="/#demo">Quiero ser taller piloto</Link>
          </Button>
        </>
      )}
    </AuthFrame>
  );
}
