"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type CodeState,
  continueWithGoogle,
  sendCode,
  verifyCode,
} from "../actions";

// One flow for new and returning people: email → 6-digit code. Google is the other door.
async function step(prev: CodeState, form: FormData): Promise<CodeState> {
  const intent = form.get("intent");
  if (intent === "back") return { step: "email" };
  if (intent === "verify") return verifyCode(prev, form);
  return sendCode(prev, form);
}

export function SignIn({
  next,
  googleFailed,
}: {
  next: string;
  googleFailed: boolean;
}) {
  const [state, action, pending] = useActionState(step, { step: "email" });
  const code = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.step === "code") code.current?.focus();
    else if (state.error) emailField.current?.focus();
  }, [state]);

  return (
    <div className="mt-8 grid gap-6">
      {state.step === "email" ? (
        <form action={action} className="grid gap-3" noValidate>
          <div className="grid gap-1.5">
            <Label htmlFor="email">Correo</Label>
            <Input
              ref={emailField}
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              // React resets the form after the action; this keeps what was typed.
              defaultValue={state.typed}
              required
              aria-invalid={state.error ? true : undefined}
              aria-describedby={state.error ? "email-error" : undefined}
            />
            {state.error && (
              <p
                id="email-error"
                className="text-app-label font-semibold text-danger"
              >
                {state.error}
              </p>
            )}
          </div>
          <Button type="submit" variant="ink" size="lg" disabled={pending}>
            {pending ? "Enviando…" : "Enviarme un código"}
          </Button>
        </form>
      ) : (
        <form action={action} className="grid gap-3" noValidate>
          <input type="hidden" name="email" value={state.email} />
          <input type="hidden" name="next" value={next} />
          <p role="status">
            Si el correo <b className="break-all">{state.email}</b> es correcto,
            ahí le llegó un código de 6 dígitos. Vence en 10 minutos.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor="code">Código</Label>
            <Input
              ref={code}
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              className="font-mono text-[1.5rem] tracking-[0.4em]"
              required
              aria-invalid={state.error ? true : undefined}
              aria-describedby={state.error ? "code-error" : undefined}
            />
            {state.error && (
              <p
                id="code-error"
                className="text-app-label font-semibold text-danger"
              >
                {state.error}
              </p>
            )}
          </div>
          <Button
            type="submit"
            name="intent"
            value="verify"
            variant="ink"
            size="lg"
            disabled={pending}
          >
            {pending ? "Revisando…" : "Entrar"}
          </Button>
          <div className="flex flex-wrap gap-x-2">
            <Button
              type="submit"
              name="intent"
              value="resend"
              variant="ghost"
              size="sm"
            >
              Enviar otro código
            </Button>
            <Button
              type="submit"
              name="intent"
              value="back"
              variant="ghost"
              size="sm"
            >
              Usar otro correo
            </Button>
          </div>
        </form>
      )}

      <div
        className="flex items-center gap-3 text-app-label text-ink-muted"
        aria-hidden="true"
      >
        <span className="h-px flex-1 bg-border-subtle" />o
        <span className="h-px flex-1 bg-border-subtle" />
      </div>
      <form action={continueWithGoogle}>
        <input type="hidden" name="next" value={next} />
        <Button type="submit" variant="outline" size="lg" className="w-full">
          Continuar con Google
        </Button>
        {googleFailed && (
          <p
            role="alert"
            className="mt-2 text-app-label font-semibold text-danger"
          >
            No pudimos entrar con Google. Intente de nuevo o use su correo.
          </p>
        )}
      </form>
    </div>
  );
}
