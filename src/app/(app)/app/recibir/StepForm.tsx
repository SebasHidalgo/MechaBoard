"use client";

import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import { belongingsText, typedBelongings } from "@/lib/belongings";
import { damagesText, type Drawing, typedDamages } from "@/lib/damage";
import { STEP_PROBLEM } from "@/lib/reception";
import { staleSafe } from "@/lib/stale-action";
import {
  differing,
  NO_VALUES,
  otherOf,
  sameStep,
  STEP_FIELDS,
  type FormStep,
  type Other,
  type StepValues,
} from "@/lib/step-values";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { ActionBar } from "./ActionBar";
import { saveStepAction } from "./actions";
import { belongingsIn, putBelongings } from "./BelongingFields";
import { ConflictDialog } from "./ConflictDialog";
import { damagesIn, putDamages } from "./DamageFields";
import {
  BROUGHT,
  LINKED,
  type PhotoStep,
  shownFields,
  StepFields,
} from "./StepFields";
import { holdTyped, sentTyped, takeTyped } from "./carried";
import { write } from "./write";

// What a sent step means, as the server reads it: the switch off, no one brings it; the zones' fields are the marks, the items' the list.
const meant = (values: Record<string, string> | undefined) =>
  values && {
    ...values,
    ...(values[BROUGHT] !== "1" && { broughtByName: "", broughtByPhone: "" }),
    damages: damagesText(typedDamages(values)),
    belongings: belongingsText(typedBelongings(values)),
  };
const broughtOn = (form: HTMLFormElement | null) => {
  const f = form?.elements.namedItem(BROUGHT);
  return f instanceof HTMLInputElement && f.checked;
};

// What the form holds now, disabled or not (a save in flight disables it).
function valuesIn(form: HTMLFormElement | null): StepValues {
  const get = (name: keyof StepValues) => {
    const f = form?.elements.namedItem(name);
    // A checkbox's value is "1" when marked, nothing when not.
    if (f instanceof HTMLInputElement && f.type === "checkbox")
      return f.checked ? f.value : "";
    return f && "value" in f ? String(f.value) : "";
  };
  const brought = (name: keyof StepValues) =>
    broughtOn(form) ? get(name) : "";
  return {
    broughtByName: brought("broughtByName"),
    broughtByPhone: brought("broughtByPhone"),
    reported: get("reported"),
    odometer: get("odometer"),
    odometerUnreadable: get("odometerUnreadable"),
    fuel: get("fuel"),
    fuelUnreadable: get("fuelUnreadable"),
    damages: damagesIn(form),
    belongings: belongingsIn(form),
    belongingsNote: get("belongingsNote"),
    photosNone: get("photosNone"),
    // Unticked, its reason is no value: the server takes none (fieldsOf).
    photosNoneReason: get("photosNone") ? get("photosNoneReason") : "",
  };
}

// Writes values as typing would, so the form, its masks and the leave prompt hear them.
function put(form: HTMLFormElement | null, values: Partial<StepValues>) {
  const sw = form?.elements.namedItem(BROUGHT);
  if (
    sw instanceof HTMLInputElement &&
    !sw.checked &&
    (values.broughtByName || values.broughtByPhone)
  )
    sw.click();
  if (values.damages) putDamages(form, values.damages);
  if (values.belongings) putBelongings(form, values.belongings);
  for (const [name, value] of Object.entries(values)) {
    const f = form?.elements.namedItem(name);
    if (f instanceof RadioNodeList) {
      const radio = [...f].find(
        (r): r is HTMLInputElement =>
          r instanceof HTMLInputElement && r.value === value,
      );
      radio?.click();
    } else if (f instanceof HTMLInputElement && f.type === "checkbox") {
      write(f, value);
    } else if (
      f instanceof HTMLInputElement ||
      f instanceof HTMLTextAreaElement
    ) {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(f),
        "value",
      )?.set?.call(f, value);
      f.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
}

// Steps 2 to 6 of a reception (F2-F, F2-G, F2-G2, R8; shared since F2-F2, docs/realtime.md): «Seguir» saves the draft on the server.
export function StepForm({
  shopId,
  receptionId,
  vehicleId,
  step,
  revision,
  formToken,
  initial,
  updatedBy,
  me,
  backHref,
  lastKm,
  lastReported,
  drawing,
  damagesLeft,
  photos,
}: {
  shopId: string;
  receptionId: string;
  vehicleId: string;
  step: FormStep;
  // The draft as the page showed it: a save from a page left behind is refused.
  revision: number;
  formToken: string;
  initial: StepValues;
  // Who saved the draft last, and who this is.
  updatedBy: { id: string; name: string | null } | null;
  me: string;
  backHref: string;
  // The vehicle's last reading and report, with their dates as the page wrote them.
  lastKm: { km: number; at: string } | null;
  lastReported: { text: string; at: string } | null;
  // Step 5's drawing, by the vehicle's type, and the saved marks it has no zone for.
  drawing: Drawing;
  damagesLeft: number;
  photos?: PhotoStep;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(saveStepAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    LINKED,
    STEP_PROBLEM,
  );
  // Acting on the step settles its own rule: the toast goes with the mark (docs/forms.md, "A step's own rule").
  const settle = (e: React.FormEvent<HTMLFormElement>) => {
    if (errors[STEP_PROBLEM]) toast.dismiss("recepcion");
    onChange(e);
  };
  const form = useRef<HTMLFormElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  // The saved draft the fields were drawn from; a newer one waits while something here is unsaved.
  const [base, setBase] = useState({ revision, initial });
  // Quiet: nothing typed, the cursor in the fields; drawn once it leaves them, a notice once something is typed.
  const [waiting, setWaiting] = useState<{
    revision: number;
    initial: StepValues;
    other: Other;
    quiet: boolean;
  } | null>(null);
  const [updated, setUpdated] = useState<Other | null>(null);
  const [comparing, setComparing] = useState<StepValues | null>(null);
  // «Guardar lo mío»: the revision it saves over, sent with replace and stay.
  const [replacing, setReplacing] = useState<number | null>(null);
  const [drawn, setDrawn] = useState(0);
  // The drawing the step opened with: another since is the vehicle's type changed under the person.
  const [opened] = useState(drawing);
  // An answer whose typed values were let go («Usar lo de …»): the fields no longer follow it.
  const [dropped, setDropped] = useState<unknown>(null);
  const sent =
    state?.ok === false && state !== dropped ? state.values : undefined;
  const v = asSent(base.initial, sent, STEP_FIELDS[step]);
  // On with someone saved, with a problem at its fields, or as it was sent.
  const brought = sent
    ? sent[BROUGHT] === "1"
    : !!(base.initial.broughtByName || base.initial.broughtByPhone);
  // Refused because another save came first, over this step's own fields: the dialog answers, not a toast.
  const conflict =
    state?.ok === false &&
    state.rowChanged &&
    (!!waiting ||
      (!sameStep(step, initial, base.initial) &&
        !sameStep(step, { ...NO_VALUES, ...meant(sent) }, initial)));
  const live = useHydrated();
  // The list's fields with a place say their own problems; the zones' only before the scripts (the drawing has no place for them), «Sin daños visibles» always.
  const refused = conflict
    ? null
    : refusalToast(state, shownFields(state, live));
  // What is typed, for the page drawn again once the draft is gone (ReceptionGone).
  const hold = () =>
    holdTyped(receptionId, {
      step,
      vehicleId,
      values: valuesIn(form.current),
      saved: base.initial,
    });
  useEffect(hold);
  // «Empezar otra con esto»: what was typed in the draft that went, back in its step's fields, not saved yet.
  useLayoutEffect(() => {
    const carried = takeTyped(receptionId, step);
    if (carried) put(form.current, carried);
  }, [receptionId, step]);

  const draw = (next: { revision: number; initial: StepValues }) => {
    setBase(next);
    setWaiting(null);
    setComparing(null);
    setDrawn((n) => n + 1);
    setDropped(state);
  };
  // In the step's fields, or in a sheet of theirs (a zone's editor on a phone, drawn outside the form).
  const within = (el: Element | null) =>
    !!el &&
    (!!fields.current?.contains(el) || !!el.closest("[data-step-fields]"));
  // Someone is on the step's fields: the cursor in them, or a zone's editor open beside the drawing.
  const editing = (el: Element | null) =>
    within(el) || !!fields.current?.querySelector("[data-zone-editor]");
  // Another save of this draft reached the page (a live update, or a refused one).
  const arrived = useEffectEvent(() => {
    if (revision === base.revision || revision === waiting?.revision) return;
    const mine = valuesIn(form.current);
    const other = otherOf(updatedBy, me);
    if (
      sameStep(step, initial, base.initial) ||
      sameStep(step, mine, initial)
    ) {
      // Nothing of this step changed, or it is what is here: the same fields, the newer revision.
      setBase({ revision, initial });
      setWaiting(null);
      setComparing(null);
      return;
    }
    const quiet = sameStep(step, mine, base.initial);
    // The cursor in one of its fields is someone editing: drawn again, the field would go from under it.
    if (quiet && !editing(document.activeElement)) {
      draw({ revision, initial });
      setUpdated(updatedBy?.id === me ? null : other);
      return;
    }
    setUpdated(null);
    setWaiting({ revision, initial, other, quiet });
  });
  useLayoutEffect(() => arrived(), [revision]);
  // A save refused because another came first: the choice, at once, with what was sent.
  const [answer, setAnswer] = useState(state);
  if (state !== answer) {
    setAnswer(state);
    setReplacing(null);
    if (state?.ok === false && state.rowChanged) {
      setComparing({ ...NO_VALUES, ...meant(state.values) });
      if (waiting?.quiet) setWaiting({ ...waiting, quiet: false });
    }
  }
  const mineSent = useRef(false);
  useEffect(() => {
    if (!mineSent.current || !state) return;
    mineSent.current = false;
    if (state.ok) {
      toast.success("Se guardó lo suyo.");
      kept.saved();
    }
  }, [state, kept]);
  // Drawn again from a save: the leave prompt measures from here.
  useEffect(() => {
    if (drawn) kept.saved();
  }, [drawn, kept]);
  const theirs = () => {
    if (waiting) draw(waiting);
  };
  const typed = () => {
    if (waiting?.quiet && !sameStep(step, valuesIn(form.current), base.initial))
      setWaiting({ ...waiting, quiet: false });
  };
  const left = (e: React.FocusEvent) => {
    if (!waiting?.quiet || editing(e.relatedTarget)) return;
    if (!sameStep(step, valuesIn(form.current), base.initial))
      return setWaiting({ ...waiting, quiet: false });
    draw(waiting);
    setUpdated(updatedBy?.id === me ? null : waiting.other);
  };
  const mineOver = () => {
    if (!waiting) return;
    flushSync(() => setReplacing(waiting.revision));
    mineSent.current = true;
    form.current?.requestSubmit();
  };

  return (
    <form
      ref={form}
      action={submit}
      onInput={(e) => {
        settle(e);
        typed();
        hold();
      }}
      onChange={settle}
      onPaste={onPaste}
      onSubmit={() => sentTyped(receptionId)}
      className="grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="recepcion" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="recepcion" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="revision" value={replacing ?? base.revision} />
      {/* The step as drawn: without scripts, the server tells another step's save from a conflict. */}
      {STEP_FIELDS[step].map((f) => (
        <input
          key={f}
          type="hidden"
          name={`base_${f}`}
          value={base.initial[f]}
        />
      ))}
      {replacing !== null && (
        <>
          <input type="hidden" name="replace" value="1" />
          <input type="hidden" name="stay" value="1" />
        </>
      )}
      <input type="hidden" name="formToken" value={formToken} />
      <div role="status" className="empty:hidden">
        {waiting && !waiting.quiet ? (
          <Notice
            tone="warning"
            title={`${waiting.other.name} guardó este paso mientras usted escribía`}
          >
            <span className="grid justify-items-start gap-3">
              <span>Lo que usted escribió sigue aquí; no se cambió nada.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setComparing(valuesIn(form.current))}
              >
                Ver cambios
              </Button>
            </span>
          </Notice>
        ) : (
          updated && <Notice>{updated.name} actualizó este paso.</Notice>
        )}
      </div>
      {waiting && comparing && (
        <ConflictDialog
          open
          onOpenChange={(open) => !open && setComparing(null)}
          other={waiting.other}
          fields={differing(step, waiting.initial, comparing)}
          theirs={waiting.initial}
          mine={comparing}
          saving={pending}
          onTheirs={theirs}
          onMine={mineOver}
        />
      )}
      <fieldset
        key={drawn}
        ref={fields}
        onBlur={left}
        disabled={pending}
        className="grid gap-6"
      >
        <StepFields
          step={step}
          values={v}
          brought={brought}
          sent={sent}
          saved={base.initial}
          errors={errors}
          setProblem={setProblem}
          drawing={drawing}
          opened={opened}
          damagesLeft={damagesLeft}
          lastKm={lastKm}
          lastReported={lastReported}
          photos={photos}
        />
      </fieldset>

      <ActionBar>
        <Link
          href={backHref}
          className={buttonVariants({
            variant: "outline",
            size: "lg",
            className: "px-5",
          })}
        >
          <ArrowLeft aria-hidden="true" weight="bold" />
          Atrás
        </Link>
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="flex-1"
        >
          {pending ? "Guardando…" : "Seguir"}
          {!pending && <ArrowRight aria-hidden="true" weight="bold" />}
        </Button>
      </ActionBar>
    </form>
  );
}
