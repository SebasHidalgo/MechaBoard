"use client";

import { ArrowLeft, RotateCw } from "lucide-react";
import Image from "next/image";
import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { AuthFrame } from "../AuthFrame";
import { continueWithGoogle, sendCode, verifyCode } from "../actions";

const RESEND_AFTER = 60;

// typed: the email as written, so React's form reset after the action puts it back.
type CodeState =
  | { step: "email"; error?: string; typed?: string }
  | { step: "code"; email: string; error?: string; notice?: string };

async function send(form: FormData): Promise<CodeState> {
  const r = await sendCode(form);
  return r.ok
    ? { step: "code", email: r.data.email }
    : { step: "email", typed: String(form.get("email") ?? ""), error: r.error };
}

// A right code signs in and moves on (the action redirects); a lost session starts over.
async function verify(form: FormData): Promise<CodeState> {
  const r = await verifyCode(form);
  if (!r.ok && r.fieldErrors?.email) return { step: "email", error: r.error };
  return {
    step: "code",
    email: String(form.get("email") ?? ""),
    error: r.ok ? undefined : r.error,
  };
}

// One flow for new and returning people: email → 6-digit code. Google is the other door.
async function step(prev: CodeState, form: FormData): Promise<CodeState> {
  const intent = form.get("intent");
  if (intent === "back") return { step: "email" };
  if (intent === "verify") return verify(form);
  const sent = await send(form);
  if (intent !== "resend" || prev.step !== "code") return sent;
  // A resend never leaves the code step: the first code may still be valid.
  return sent.step === "code"
    ? { ...sent, notice: "Le mandamos otro código." }
    : { step: "code", email: prev.email, notice: sent.error };
}

export function SignIn({
  next,
  googleFailed,
}: {
  next: string;
  googleFailed: boolean;
}) {
  const [state, action, pending] = useActionState(step, { step: "email" });
  const emailField = useRef<HTMLInputElement>(null);
  const verify = useRef<HTMLButtonElement>(null);
  // What the board stamps; cleared by a wrong code. `sends` restarts the resend countdown.
  const [code, setCode] = useState({ for: state, digits: "", sends: 0 });
  if (code.for !== state) {
    const sent =
      state.step === "code" &&
      (code.for.step === "email" || state.notice !== undefined);
    setCode({
      for: state,
      // Kept only while staying on the code step (a resend); a wrong code or another email clears them.
      digits:
        state.step === "code" && code.for.step === "code" && !state.error
          ? code.digits
          : "",
      sends: code.sends + (sent ? 1 : 0),
    });
  }
  useEffect(() => {
    if (state.step === "email" && state.error) emailField.current?.focus();
  }, [state]);

  if (state.step === "code")
    return (
      <AuthFrame
        scene={{ step: "codigo", digits: code.digits }}
        eyebrow="Entrar · código"
        title="Revise su correo"
        lead={
          <p role="status" id="code-lead">
            Si <b className="break-all text-ink">{state.email}</b> es correcto,
            ahí le llegó un código de 6 dígitos. Vence en 10 minutos.
            {state.notice && (
              <b className="mt-2 block text-ink">{state.notice}</b>
            )}
          </p>
        }
      >
        <form action={action} className="grid gap-4" noValidate>
          <input type="hidden" name="email" value={state.email} />
          <input type="hidden" name="next" value={next} />
          <CodeField
            digits={code.digits}
            error={state.error}
            onDigits={(digits, input) => {
              setCode((c) => ({ ...c, digits }));
              // The sixth digit sends the code on its own.
              if (digits.length === 6 && !pending) {
                input.value = digits;
                input.form?.requestSubmit(verify.current);
              }
            }}
          />
          <Button
            ref={verify}
            type="submit"
            name="intent"
            value="verify"
            size="lg"
            className="w-full"
            disabled={pending}
          >
            {pending ? "Revisando…" : "Entrar"}
          </Button>
          <div className="grid gap-2 min-[420px]:grid-cols-2">
            <ResendButton key={code.sends} pending={pending} />
            <Button
              type="submit"
              name="intent"
              value="back"
              variant="outline"
              size="sm"
              className="px-2"
              disabled={pending}
            >
              <ArrowLeft aria-hidden="true" strokeWidth={2.5} />
              Otro correo
            </Button>
          </div>
        </form>
      </AuthFrame>
    );

  return (
    <AuthFrame
      scene={{ step: "entrar" }}
      eyebrow="Entrar"
      title="Entre a su taller"
      lead={
        <p>
          Escriba su correo y le mandamos un código. Si es su primera vez, así
          crea su cuenta.
        </p>
      }
    >
      <form action={action} className="grid gap-4" noValidate>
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
      <form action={continueWithGoogle}>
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
        {googleFailed && (
          <p
            role="alert"
            className="mt-2 text-app-label font-semibold text-danger"
          >
            No pudimos entrar con Google. Intente de nuevo o use su correo.
          </p>
        )}
      </form>
    </AuthFrame>
  );
}

// "Otro código" waits a minute after each send: Auth refuses earlier requests anyway.
function ResendButton({ pending }: { pending: boolean }) {
  const [left, setLeft] = useState(RESEND_AFTER);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <Button
      type="submit"
      name="intent"
      value="resend"
      variant="outline"
      size="sm"
      className="px-2"
      disabled={pending || left > 0}
    >
      <RotateCw aria-hidden="true" strokeWidth={2.5} />
      {left > 0 ? (
        <span>
          Otro código{" "}
          <span className="numeric">
            ({Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")})
          </span>
        </span>
      ) : (
        "Otro código"
      )}
    </Button>
  );
}

// Six plate-style boxes over one real input: autofill, paste and screen readers see a normal field.
function CodeField({
  digits,
  error,
  onDigits,
}: {
  digits: string;
  error?: string;
  onDigits: (digits: string, input: HTMLInputElement) => void;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="code">Código</Label>
      <div className="relative">
        <input
          id="code"
          name="code"
          value={digits}
          onChange={(e) =>
            onDigits(
              e.target.value.replace(/\D/g, "").slice(0, 6),
              e.currentTarget,
            )
          }
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // The code step opens on this field.
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={`code-lead ${error ? "code-error" : "code-hint"}`}
          className="peer absolute inset-0 z-raised size-full cursor-text opacity-0"
        />
        <div
          aria-hidden="true"
          className="grid grid-cols-6 gap-1.5 rounded-control peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus sm:gap-2"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              className={cn(
                "grid h-16 place-items-center rounded-control border-3 bg-surface-raised display-plate numeric text-[2.25rem] leading-none transition-colors duration-(--duration-fast) ease-standard",
                // Back to normal as soon as the person types again.
                error && !digits ? "border-danger" : "border-border-strong",
                focused &&
                  i === Math.min(digits.length, 5) &&
                  "bg-accent text-accent-ink",
              )}
            >
              {digits[i] ?? ""}
            </span>
          ))}
        </div>
      </div>
      {error ? (
        <p id="code-error" className="text-app-label font-semibold text-danger">
          {error}
        </p>
      ) : (
        <p id="code-hint" className="text-app-label text-ink-muted">
          Puede pegarlo completo. Al completar el sexto dígito, entra de una
          vez.
        </p>
      )}
    </div>
  );
}
