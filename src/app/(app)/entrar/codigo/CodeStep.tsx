"use client";

import { ArrowLeft, RotateCw } from "lucide-react";
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import { StaleReload } from "@/components/ui/stale-reload";
import { staleSafe } from "@/lib/stale-action";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { AuthFrame } from "../../AuthFrame";
import { codeStep } from "../../actions";

// True once the page's scripts run; false on the server and while hydrating.
const noop = () => () => {};
const useScripts = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

// One form; each button's intent says what to do, so it posts before the scripts arrive.
export function CodeStep({
  formToken,
  resent,
  used,
  email,
  next,
  resendIn,
  resendAfter,
}: {
  formToken: string;
  // Another code went out before the page's scripts arrived.
  resent: boolean;
  // A second tap repeated a code the first had already used.
  used: boolean;
  email: string;
  next: string;
  // Seconds "Otro código" still waits, counted by the server from the cookie; and after a send.
  resendIn: number;
  resendAfter: number;
}) {
  const [state, action, pending] = useActionState(staleSafe(codeStep), null);
  const failed = state?.ok === false ? state : null;
  const error = failed?.fieldErrors?.code;
  // A resend's answer, or why it failed: the first code may still be valid.
  const notice = state?.ok
    ? state.data.notice
    : failed && !failed.fieldErrors
      ? failed.error
      : !state && used
        ? "Ese código ya se usó. Pida uno nuevo para entrar."
        : !state && resent
          ? "Le mandamos otro código."
          : undefined;
  const verify = useRef<HTMLButtonElement>(null);
  // React empties the form after each answer, so the board starts over; `sends` restarts the wait.
  const [code, setCode] = useState({ for: state, digits: "", sends: 0 });
  if (code.for !== state)
    setCode({
      for: state,
      digits: "",
      sends: code.sends + (state?.ok && state.data.notice ? 1 : 0),
    });
  const adopt = useCallback(
    (digits: string) =>
      setCode((c) => (c.digits === digits ? c : { ...c, digits })),
    [],
  );

  return (
    <AuthFrame
      scene={{ step: "codigo", digits: code.digits }}
      eyebrow="Entrar · código"
      title="Revise su correo"
      lead={
        <p role="status" id="code-lead">
          Si <b className="break-all text-ink">{email}</b> es correcto, ahí le
          llegó un código de 6 dígitos. Vence en 10 minutos.
          {notice && <b className="mt-2 block text-ink">{notice}</b>}
        </p>
      }
    >
      <form action={action} className="grid gap-4" noValidate>
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="next" value={next} />
        <CodeField
          digits={code.digits}
          error={error}
          onAdopt={adopt}
          onDigits={(digits, input) => {
            setCode((c) => ({ ...c, digits }));
            // The sixth digit sends the code on its own.
            if (digits.length === 6 && !pending)
              input.form?.requestSubmit(verify.current);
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
          <ResendButton
            key={code.sends}
            pending={pending}
            wait={code.sends ? resendAfter : resendIn}
          />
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
            Usar otro correo
          </Button>
        </div>
        {failed?.stale && <StaleReload />}
      </form>
    </AuthFrame>
  );
}

// A minute after each send (Auth refuses sooner); the first wait comes from the server.
function ResendButton({ pending, wait }: { pending: boolean; wait: number }) {
  const [left, setLeft] = useState(wait);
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

const clean = (v: string) => v.replace(/\D/g, "").slice(0, 6);

// One real uncontrolled input; once the scripts run it sits invisible over six plate-style boxes.
function CodeField({
  digits,
  error,
  onAdopt,
  onDigits,
}: {
  digits: string;
  error?: string;
  onAdopt: (digits: string) => void;
  onDigits: (digits: string, input: HTMLInputElement) => void;
}) {
  const scripts = useScripts();
  const [focused, setFocused] = useState(false);
  // Digits typed before the scripts ran reach the boxes; sending them stays the person's tap.
  const adopt = useCallback(
    (input: HTMLInputElement | null) => {
      if (input?.value) onAdopt(clean(input.value));
    },
    [onAdopt],
  );
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="code">Código</Label>
      <div className="relative">
        <input
          ref={adopt}
          id="code"
          name="code"
          onChange={(e) => {
            const value = clean(e.target.value);
            e.currentTarget.value = value;
            onDigits(value, e.currentTarget);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // The code step opens on this field.
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={`code-lead ${error ? "code-error" : "code-hint"}`}
          className={
            scripts
              ? "peer absolute inset-0 z-raised size-full cursor-text opacity-0"
              : "h-16 w-full rounded-control border-3 border-border-strong bg-surface-raised px-4 display-plate numeric text-[2.25rem] tracking-[0.3em]"
          }
        />
        {scripts && (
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
        )}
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
