"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import type { Correctable } from "@/lib/corrections";
import type { Drawing } from "@/lib/damage";
import { STEP_PROBLEM } from "@/lib/reception";
import { isFormStep, STEP_FIELDS, type StepValues } from "@/lib/step-values";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { PROMISE_LINKED, PromiseFields } from "../recibir/PromiseFields";
import {
  BROUGHT,
  LINKED,
  shownFields,
  StepFields,
} from "../recibir/StepFields";
import { correctReceptionAction } from "./actions";

/** One part of a received reception, corrected (F2-H2, R12): the step's own fields, or the promise's pickers; saved, the reception's page lists it. */
export function CorrectionForm({
  shopId,
  receptionId,
  step,
  revision,
  formToken,
  initial,
  drawing,
  promise,
  cancelHref,
}: {
  shopId: string;
  receptionId: string;
  step: Correctable;
  // The reception as the page showed it: a correction from a page left behind is refused.
  revision: number;
  formToken: string;
  initial: StepValues;
  drawing: Drawing;
  // The promise's pickers: today and the last day, in Costa Rica, and the promise as it is.
  promise: { today: string; max: string; date: string; time: string };
  cancelHref: string;
}) {
  // The page as first shown: the shop's live fetches re-render it, and a save is checked against what it showed.
  const [shown] = useState(() => ({ revision, initial, promise }));
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(correctReceptionAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    step === 8 ? PROMISE_LINKED : LINKED,
    STEP_PROBLEM,
  );
  // Acting on the part settles its own rule: the toast goes with the mark (docs/forms.md, "A step's own rule").
  const settle = (e: React.FormEvent<HTMLFormElement>) => {
    if (errors[STEP_PROBLEM]) toast.dismiss("correccion");
    onChange(e);
  };
  const live = useHydrated();
  const sent = state?.ok === false ? state.values : undefined;
  const v = isFormStep(step)
    ? asSent(shown.initial, sent, STEP_FIELDS[step])
    : shown.initial;
  const brought = sent
    ? sent[BROUGHT] === "1"
    : !!(shown.initial.broughtByName || shown.initial.broughtByPhone);
  const refused = refusalToast(
    state,
    step === 8 ? ["date", "time"] : shownFields(state, live),
  );
  return (
    <form
      action={submit}
      onInput={settle}
      onChange={settle}
      onPaste={onPaste}
      className="grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="correccion" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="correccion" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="revision" value={shown.revision} />
      <input type="hidden" name="formToken" value={formToken} />
      {step === 8 ? (
        <PromiseFields
          legend="Se lo promete para"
          today={shown.promise.today}
          max={shown.promise.max}
          sent={sent}
          initial={shown.promise}
          errors={errors}
          setProblem={setProblem}
          disabled={pending}
        />
      ) : (
        <fieldset disabled={pending} className="grid gap-6">
          <StepFields
            step={step}
            values={v}
            brought={brought}
            sent={sent}
            saved={shown.initial}
            errors={errors}
            setProblem={setProblem}
            drawing={drawing}
            lastKm={null}
            lastReported={null}
          />
        </fieldset>
      )}
      <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="w-full sm:w-auto"
        >
          {pending ? "Guardando…" : "Guardar corrección"}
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
