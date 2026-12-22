"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState, useCallback, useId, useRef, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { CodeField } from "@/components/ui/code-field";
import { PageHeader } from "@/components/ui/page-header";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { brand } from "@/lib/brand";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { AuthFrame } from "../AuthFrame";
import { HowItWorks } from "@/components/ui/how-it-works";
import { confirmFactor, verifyFactor } from "./factor-actions";

// A new app's QR and its first code, or the code on the way in, typed into six boxes.
export function CodeForm(
  props:
    | { mode: "enrol"; qr: string; secret: string; framed?: boolean }
    | { mode: "check"; next: string },
) {
  const [state, action, pending] = useActionState(
    staleSafe(props.mode === "enrol" ? confirmFactor : verifyFactor),
    useKept().answer,
  );
  const failed = state?.ok === false ? state : null;
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const refused = refusalToast(state, ["code"]);
  const [code, setCode] = useState({ for: state, digits: "" });
  if (code.for !== state) setCode({ for: state, digits: "" });
  // Stable: the field adopts digits typed before the scripts through a ref callback.
  const adopt = useCallback(
    (digits: string) =>
      setCode((c) => (c.digits === digits ? c : { ...c, digits })),
    [],
  );
  const send = useRef<HTMLButtonElement>(null);
  const lead = useId();
  const enrol = props.mode === "enrol";
  const title = enrol ? "Escanee el código" : "Su código de seguridad";
  const leadText = enrol
    ? "Abra su app autenticadora, agregue una cuenta y escanee este código. Después escriba los 6 dígitos que le muestra."
    : `Escriba los 6 dígitos que le muestra su app autenticadora para ${brand.name}.`;
  const body = (
    <>
      {refused ? (
        <AnswerToast {...refused} id="factor" stamp={state} />
      ) : (
        failed && <ToastGone id="factor" stamp={state} />
      )}
      {enrol && (
        <div className="mb-6 grid justify-items-center gap-3">
          <Image
            src={props.qr}
            alt="Código QR para su app autenticadora"
            width={208}
            height={208}
            unoptimized
            className="rounded-control border-2 border-border-strong bg-surface-raised p-2"
          />
          <p className="text-center text-app-label text-ink-muted">
            ¿No puede escanearlo? Escriba esta clave en la app:
          </p>
          <code className="rounded-control bg-surface-sunken px-3 py-2 text-center font-mono text-app-field font-bold tracking-wider break-words select-all">
            {props.secret.match(/.{1,4}/g)?.join(" ")}
          </code>
        </div>
      )}
      <form
        action={action}
        onInput={onChange}
        onPaste={onPaste}
        onChange={onChange}
        className="grid gap-4"
        noValidate
      >
        {!enrol && <input type="hidden" name="next" value={props.next} />}
        <CodeField
          lead={lead}
          hint="Al completar el sexto dígito, se revisa de una vez."
          digits={code.digits}
          error={errors.code}
          onAdopt={adopt}
          onDigits={(digits, input) => {
            setCode((c) => ({ ...c, digits }));
            if (digits.length === 6 && !pending)
              input.form?.requestSubmit(send.current);
          }}
        />
        <Button
          ref={send}
          type="submit"
          size="lg"
          className="w-full"
          disabled={pending}
        >
          {pending
            ? "Revisando…"
            : enrol
              ? "Confirmar"
              : "Entrar a Administración"}
        </Button>
      </form>
      {enrol ? (
        <Button asChild variant="ghost" size="sm" className="mt-3 w-full">
          <Link href="/admin/seguridad">Cancelar</Link>
        </Button>
      ) : (
        <p className="mt-4 text-app-label text-ink-muted">
          ¿No tiene esa app a mano? Use el código de su app de respaldo.
        </p>
      )}
    </>
  );
  // Another app, added from inside Administración: its frame's page head and one card.
  if (props.mode === "enrol" && props.framed)
    return (
      <div className="grid gap-8 md:gap-10">
        <PageHeader
          back={{ href: "/admin/seguridad", label: "Seguridad" }}
          title={title}
          lead={<span id={lead}>{leadText}</span>}
        />
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-6">
            <div className="mx-auto max-w-md">{body}</div>
          </div>
          <HowItWorks
            lines={[
              "Sirve la app del celular o la de su gestor de contraseñas.",
              "La app nueva cuenta desde que confirma su primer código.",
              "Después, en Seguridad, puede quitar la que ya no use.",
            ]}
          />
        </div>
      </div>
    );
  return (
    <AuthFrame
      scene={{ step: "codigo" }}
      title={title}
      lead={<p id={lead}>{leadText}</p>}
    >
      {body}
    </AuthFrame>
  );
}
