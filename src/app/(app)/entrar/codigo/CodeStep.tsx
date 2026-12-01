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
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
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
  // Every answer of this step replaces the last: one toast, id "codigo".
  const refused = refusalToast(state, ["code"]);
  const answer = state?.ok
    ? state.data.notice && {
        variant: "success" as const,
        text: state.data.notice,
      }
    : refused
      ? refused
      : !state && used
        ? {
            variant: "warning" as const,
            // Names «Otro código» only while it can be pressed.
            text:
              resendIn > 0
                ? "Ese código ya se usó. En un momento puede pedir otro."
                : "Ese código ya se usó. Pida uno nuevo con «Otro código».",
          }
        : !state && resent
          ? { variant: "success" as const, text: "Le mandamos otro código." }
          : null;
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
      title="Revise su correo"
      lead={
        <p id="code-lead">
          Si <b className="break-all text-ink">{email}</b> es correcto, ahí le
          llegó un código de 6 dígitos. Vence en 10 minutos.
        </p>
      }
    >
      {answer ? (
        <AnswerToast {...answer} id="codigo" stamp={state ?? answer.text} />
      ) : (
        failed && <ToastGone id="codigo" stamp={state} />
      )}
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
