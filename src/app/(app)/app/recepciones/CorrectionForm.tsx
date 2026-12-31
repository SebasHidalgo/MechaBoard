"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";
import { useKept } from "@/components/kept-form";
import { useSavedElsewhere, type Saved } from "@/components/saved-elsewhere";
import { Button, buttonVariants } from "@/components/ui/button";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import { correctHref, type Correctable } from "@/lib/corrections";
import {
  damagesFrom,
  type Drawing,
  kindField,
  damagesText,
  loneNotes,
  notedOver,
  notesLeft,
  notOffered,
} from "@/lib/damage";
import { STEP_PROBLEM } from "@/lib/reception";
import {
  sameStep,
  STEP_FIELDS,
  stepParts,
  type StepValues,
  asFields,
  BROUGHT,
  meant,
} from "@/lib/step-values";
import { staleSafe } from "@/lib/stale-action";
import { fieldOf, useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { notedAlone } from "../recibir/DamageFields";
import {
  linked,
  settles,
  shownFields,
  StepFields,
} from "../recibir/StepFields";
import { correctReceptionAction } from "./actions";

/** One part of a received reception, corrected (F2-H2, R12): the step's own fields; saved, the reception's page lists it. */
export function CorrectionForm({
  shopId,
  receptionId,
  step,
  formToken,
  now,
  me,
  drawing,
  cancelHref,
}: {
  shopId: string;
  receptionId: string;
  step: Correctable;
  formToken: string;
  // The reception as it is, and who corrected this part last.
  now: Saved<StepValues>;
  me: string;
  drawing: Drawing;
  cancelHref: string;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(correctReceptionAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    linked,
    STEP_PROBLEM,
  );
  const live = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const { drawn, sent, said, hidden, comparison, notice } = useSavedElsewhere({
    form,
    parts: stepParts(step),
    what: "esta parte",
    now,
    me,
    page: correctHref(receptionId, step),
    state,
    pending,
    toastId: "correccion",
    // Only a note typed alone, over a part they marked: a choice between the two notes.
    values: (typed, was, theirs) => {
      const mine = meant(typed);
      const noted =
        step === 5 &&
        sameStep(step, mine, was) &&
        notedOver(damagesFrom(theirs.damages), typed);
      return noted ? { ...mine, damages: damagesText(noted) } : mine;
    },
    fields: (v, typed) => ({ ...asFields(v), ...loneNotes(typed) }),
    // Notes alone are all this person typed: the ones on parts they did not mark are answered later.
    stays: (typed, was, theirs) => {
      if (step !== 5 || !sameStep(step, meant(typed), was)) return;
      const left = notesLeft(damagesFrom(theirs.damages), typed);
      return left ? { ...asFields(theirs), ...left } : undefined;
    },
    loose: () => notedAlone(form.current),
  });
  // Marks this person kept that no part offers now: sent once, for the save to say so at the part, never dropped in silence.
  const told = state?.ok === false ? state.fieldErrors : undefined;
  const unoffered =
    step === 5 && sent
      ? notOffered(drawing, damagesFrom(drawn.damages), sent).filter(
          ({ zone }) => !told?.[kindField(zone)],
        )
      : [];
  const v = asSent(drawn, sent, STEP_FIELDS[step]);
  const brought = sent
    ? sent[BROUGHT] === "1"
    : !!(drawn.broughtByName || drawn.broughtByPhone);
  const refused = said ? null : refusalToast(state, shownFields(state, live));
  // Answered, what the toast says goes with it (docs/forms.md, "A step's own rule").
  const settle = (e: React.FormEvent<HTMLFormElement>) => {
    if (settles(fieldOf(e), errors, refused?.text)) toast.dismiss("correccion");
    onChange(e);
  };
  return (
    <form
      ref={form}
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
      <input type="hidden" name="formToken" value={formToken} />
      {hidden}
      {unoffered.map(({ name }) => (
        <input key={name} type="hidden" name={name} value="1" />
      ))}
      {comparison}
      <fieldset disabled={pending} className="grid gap-6">
        <StepFields
          step={step}
          values={v}
          brought={brought}
          sent={sent}
          saved={drawn}
          errors={errors}
          setProblem={setProblem}
          drawing={drawing}
          lastKm={null}
          lastReported={null}
        />
      </fieldset>
      <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
        <Button
          type="submit"
          size="lg"
          pending={pending}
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
      {notice}
    </form>
  );
}
