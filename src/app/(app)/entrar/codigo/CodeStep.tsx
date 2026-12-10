"use client";

import { ArrowClockwise, ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { Notice } from "@/components/ui/notice";
import { useKept } from "@/components/kept-form";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { brand } from "@/lib/brand";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { AuthFrame } from "../../AuthFrame";
import { CodeField } from "../../CodeField";
import { codeStep } from "../../actions";

// One form; each button's intent says what to do, so it posts before the scripts arrive.
export function CodeStep({
  formToken,
  resent,
  used,
  full,
  email,
  fromInvitation,
  next,
  resendIn,
  resendAfter,
}: {
  formToken: string;
  // Another code went out before the page's scripts arrived.
  resent: boolean;
  // A second tap repeated a code the first had already used.
  used: boolean;
  // The address's hour was full: nothing went out this time (decision 1 of F1-K's questions).
  full: string | null;
  email: string;
  // Sent to a shop invitation's address: the page knows it only masked.
  fromInvitation: boolean;
  next: string;
  // Seconds "Otro código" still waits, counted by the server from the cookie; and after a send.
  resendIn: number;
  resendAfter: number;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(codeStep),
    useKept().answer,
  );
  const failed = state?.ok === false ? state : null;
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const error = errors.code;
  // Every answer of this step replaces the last: one toast, id "codigo".
  const refused = refusalToast(state, ["code"]);
  const answer = state?.ok
    ? state.data.notice && {
        variant: state.data.full ? ("warning" as const) : ("success" as const),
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
          ? {
              variant: "success" as const,
              text: fromInvitation
                ? "Le mandamos otro código."
                : "Si su correo está registrado, le mandamos otro código.",
            }
          : null;
  const verify = useRef<HTMLButtonElement>(null);
  // React empties the form after each answer, so the boxes start over; `sends` restarts the wait.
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
      scene={{ step: "codigo" }}
      title="Revise su correo"
      lead={
        fromInvitation ? (
          <p id="code-lead">
            Le mandamos un código de 6 dígitos a{" "}
            <b className="text-ink">
              <Email address={email} />
            </b>
            , el correo de la invitación. Vence en 10 minutos.
          </p>
        ) : (
          <p id="code-lead">
            Si su correo está registrado en {brand.name}, le mandamos un código
            de 6 dígitos a{" "}
            <b className="text-ink">
              <Email address={email} />
            </b>
            . Revise también la carpeta de correo no deseado. Vence en 10
            minutos.
          </p>
        )
      }
    >
      {full && !state && (
        <Notice tone="warning" className="mb-5">
          {full}
        </Notice>
      )}
      {answer ? (
        <AnswerToast
          {...answer}
          id="codigo"
          stamp={state ?? answer.text}
          from={state ? undefined : ["codigo", "reenviado"]}
        />
      ) : (
        failed && <ToastGone id="codigo" stamp={state} />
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
        <CodeField
          lead="code-lead"
          hint="Puede pegarlo completo. Al completar el sexto dígito, entra de una vez."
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
            <ArrowLeft aria-hidden="true" weight="bold" />
            Usar otro correo
          </Button>
        </div>
      </form>
      {!fromInvitation && !/^\/(invitacion|registro)\//.test(next) && (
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
      <ArrowClockwise aria-hidden="true" weight="bold" />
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
