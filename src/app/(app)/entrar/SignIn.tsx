"use client";

import Image from "next/image";
import { useActionState, useEffect, useRef } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthFrame } from "../AuthFrame";
import { continueWithGoogle, requestCode } from "../actions";

// The email step; the code then opens on its own page (/entrar/codigo).
export function SignIn({
  formToken,
  next,
  googleFailed,
  codeExpired,
}: {
  formToken: string;
  next: string;
  googleFailed: boolean;
  codeExpired: boolean;
}) {
  const [state, action, pending] = useActionState(staleSafe(requestCode), null);
  const failed = state?.ok === false ? state : null;
  const error = failed?.fieldErrors?.email;
  const refused = refusalToast(state, ["email"]);
  const emailField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (error) emailField.current?.focus();
  }, [error]);

  return (
    <AuthFrame
      scene={{ step: "entrar" }}
      title="Entre a su taller"
      lead={
        <p>
          Escriba su correo y le mandamos un código. Si es su primera vez, así
          crea su cuenta.
        </p>
      }
    >
      {codeExpired && (
        <AnswerToast
          variant="warning"
          text="Su código venció. Escriba su correo y le mandamos otro."
          id="entrar"
        />
      )}
      {googleFailed && (
        <AnswerToast
          variant="error"
          text="No pudimos entrar con Google. Intente de nuevo o use su correo."
          id="entrar"
        />
      )}
      {refused ? (
        <AnswerToast {...refused} id="entrar" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="entrar" stamp={state} />
      )}
      <form action={action} className="grid gap-4" noValidate>
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor="email">Correo</Label>
          <Input
            ref={emailField}
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="nombre@gmail.com"
            className="h-14"
            // React resets the form after the action; this keeps what was typed.
            defaultValue={failed?.values?.email}
            required
            maxLength={254}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "email-error" : undefined}
          />
          {error && (
            <p
              id="email-error"
              className="text-app-label font-semibold text-danger"
            >
              {error}
            </p>
          )}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Enviando…" : "Enviarme un código"}
        </Button>
      </form>

      <div
        className="my-5 flex items-center gap-3 text-app-label font-semibold text-ink-muted"
        aria-hidden="true"
      >
        <span className="h-0.5 flex-1 bg-border-subtle" />o
        <span className="h-0.5 flex-1 bg-border-subtle" />
      </div>
      <ActionForm action={continueWithGoogle}>
        <input type="hidden" name="next" value={next} />
        {/* Google's sign-in branding: white button, the standard G, unaltered. */}
        <Button
          type="submit"
          variant="outline"
          size="lg"
          className="w-full bg-surface-raised"
        >
          <Image
            src="/brand/google-g.svg"
            alt=""
            width={20}
            height={20}
            unoptimized
          />
          Continuar con Google
        </Button>
      </ActionForm>
    </AuthFrame>
  );
}
