"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { setEstimateAction } from "./actions";
import { ESTIMATE_LINKED, EstimateFields } from "./EstimateFields";

/** A received reception's estimated date, set or changed (F2-J3): the pickers; saved, the reception's page shows it, its history the line. */
export function EstimateForm({
  shopId,
  receptionId,
  formToken,
  pickers,
  cancelHref,
}: {
  shopId: string;
  receptionId: string;
  formToken: string;
  // Today and the last day, in Costa Rica, and the date as it is (empty until set).
  pickers: { today: string; max: string; date: string; time: string };
  cancelHref: string;
}) {
  // As first shown: a live fetch re-renders the page, and the fields keep what is typed.
  const [shown] = useState(pickers);
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(setEstimateAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    ESTIMATE_LINKED,
  );
  const sent = state?.ok === false ? state.values : undefined;
  const refused = refusalToast(state, ["date", "time"]);
  return (
    <form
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
      <EstimateFields
        legend="Fecha estimada"
        today={shown.today}
        max={shown.max}
        sent={sent}
        initial={shown.date ? shown : undefined}
        errors={errors}
        setProblem={setProblem}
        disabled={pending}
      />
      <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="w-full sm:w-auto"
        >
          {pending ? "Guardando…" : "Guardar fecha estimada"}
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
  );
}
