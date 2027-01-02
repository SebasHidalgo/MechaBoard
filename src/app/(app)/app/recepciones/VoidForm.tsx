"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldError } from "@/components/ui/field-error";
import { Textarea } from "@/components/ui/textarea";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { VOID_REASON_MAX } from "@/lib/corrections";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { voidReceptionAction } from "./actions";

const NO_REASON = "Escriba por qué la anula.";

/** Voiding a received reception with its reason (F2-H2, R12): confirmed in its dialog; before the scripts, this page is the confirmation. */
export function VoidForm({
  shopId,
  receptionId,
  number,
  order,
  formToken,
  cancelHref,
}: {
  shopId: string;
  receptionId: string;
  // R-0142, as the dialog names it.
  number: string;
  // OT-0142, voided with it.
  order: string;
  formToken: string;
  cancelHref: string;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(voidReceptionAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(state);
  const form = useRef<HTMLFormElement>(null);
  const reason = useId();
  const [asking, setAsking] = useState(false);
  const live = useHydrated();
  const sent = state?.ok === false ? state.values : undefined;
  const refused = refusalToast(state, ["reason"]);
  return (
    <>
      <form
        ref={form}
        action={submit}
        onInput={onChange}
        onChange={onChange}
        onPaste={onPaste}
        onSubmit={(e) => {
          if (!live) return;
          e.preventDefault();
          const typed = new FormData(e.currentTarget).get("reason");
          if (!String(typed ?? "").trim()) {
            setProblem("reason", NO_REASON);
            e.currentTarget.querySelector("textarea")?.focus();
            return;
          }
          setAsking(true);
        }}
        className="grid gap-6"
      >
        {refused ? (
          <AnswerToast {...refused} id="anular" stamp={state} />
        ) : (
          state?.ok === false && <ToastGone id="anular" stamp={state} />
        )}
        <input type="hidden" name="shopId" value={shopId} />
        <input type="hidden" name="receptionId" value={receptionId} />
        <input type="hidden" name="formToken" value={formToken} />
        <div className="grid gap-1.5">
          <label htmlFor={reason} className="text-app-label font-bold">
            Por qué la anula
          </label>
          <Textarea
            id={reason}
            name="reason"
            rows={4}
            className="min-h-32"
            required
            maxLength={VOID_REASON_MAX}
            defaultValue={sent?.reason}
            placeholder="Ej.: Se recibió dos veces el mismo vehículo."
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={
              errors.reason
                ? `${reason}-error ${reason}-hint`
                : `${reason}-hint`
            }
          />
          {errors.reason && (
            <FieldError id={`${reason}-error`}>{errors.reason}</FieldError>
          )}
          <p id={`${reason}-hint`} className="text-app-label text-ink-muted">
            Queda en la recepción, con quién la anuló y cuándo.
          </p>
        </div>
        <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
          <Button
            type="submit"
            variant="destructive"
            size="lg"
            pending={pending}
            className="w-full sm:w-auto"
          >
            {pending ? "Anulando…" : "Anular recepción"}
          </Button>
          <Link
            href={cancelHref}
            className={buttonVariants({
              variant: "ghost",
              size: "lg",
              className: "w-full sm:w-auto",
            })}
          >
            Cancelar
          </Link>
        </div>
      </form>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        destructive
        eyebrow="Queda anulada"
        title={`¿Anular la recepción ${number}?`}
        description={`No se puede deshacer. Su orden ${order} se anula con ella. El número no se usa de nuevo; lo anotado y lo que aceptó el cliente quedan para consulta.`}
        confirmLabel="Sí, anular"
        // On success the action lands on the reception's page; only a refusal comes back.
        onConfirm={() => voidReceptionAction(new FormData(form.current!))}
      />
    </>
  );
}
