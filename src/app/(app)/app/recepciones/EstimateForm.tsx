"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";
import { useKept } from "@/components/kept-form";
import { useSavedElsewhere, type Saved } from "@/components/saved-elsewhere";
import { buttonVariants } from "@/components/ui/button";
import { PressButton } from "@/components/ui/press-button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { estimateSent, estimateTyped } from "@/lib/acceptance";
import { refusalToast } from "@/lib/answer";
import { estimateParts, type EstimateFormValues } from "@/lib/form-parts";
import { estimateHref } from "@/lib/reception";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { setEstimateAction } from "./actions";
import { ESTIMATE_LINKED, EstimateFields } from "./EstimateFields";

/** A received reception's estimated date, set or changed (F2-J3): the pickers; saved, the reception's page shows it, its history the line. */
export function EstimateForm({
  shopId,
  receptionId,
  formToken,
  today,
  max,
  now,
  me,
  cancelHref,
}: {
  shopId: string;
  receptionId: string;
  formToken: string;
  // Today and the last day, in Costa Rica.
  today: string;
  max: string;
  // The date as it is (empty until set), and who set it.
  now: Saved<EstimateFormValues>;
  me: string;
  cancelHref: string;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(setEstimateAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    ESTIMATE_LINKED,
  );
  const form = useRef<HTMLFormElement>(null);
  const { drawn, sent, said, hidden, comparison, notice } = useSavedElsewhere({
    form,
    parts: estimateParts,
    what: "la fecha estimada",
    now,
    me,
    page: estimateHref(receptionId),
    state,
    pending,
    values: (typed) => estimateTyped(typed, today),
    fields: estimateSent,
  });
  const refused = said ? null : refusalToast(state, ["date", "time"]);
  return (
    <form
      ref={form}
      action={submit}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
      className="grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="fecha" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="fecha" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <input type="hidden" name="formToken" value={formToken} />
      {hidden}
      {comparison}
      <EstimateFields
        legend="Fecha estimada"
        today={today}
        max={max}
        sent={sent}
        initial={drawn.date ? drawn : undefined}
        errors={errors}
        setProblem={setProblem}
        disabled={pending}
      />
      {notice}
      <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
        <PressButton
          type="submit"
          size="lg"
          pending={pending}
          className="w-full sm:w-auto"
        >
          {pending ? "Guardando…" : "Guardar fecha estimada"}
        </PressButton>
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
  );
}
