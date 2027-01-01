"use client";

import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import {
  useActionState,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { ArrivingNotice } from "@/components/arriving-notice";
import { ConflictDialog } from "@/components/conflict-dialog";
import { useKept } from "@/components/kept-form";
import { SeeChanges } from "@/components/see-changes";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import type { Drawing } from "@/lib/damage";
import { BASE, baseIn } from "@/lib/form-changes";
import {
  LEAVE,
  MOVE,
  STEP_FORM,
  STEP_PROBLEM,
  stepHref,
} from "@/lib/reception";
import { staleSafe } from "@/lib/stale-action";
import {
  differing,
  NO_VALUES,
  otherOf,
  sameStep,
  STEP_FIELDS,
  stepRows,
  type FormStep,
  type Other,
  type StepValues,
  BROUGHT,
  meant,
} from "@/lib/step-values";
import { fieldOf, useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { ActionBar } from "./ActionBar";
import { saveStepAction } from "./actions";
import { belongingsIn, putBelongings } from "./BelongingFields";
import { damagesIn, notedAlone, putDamages } from "./DamageFields";
import {
  linked,
  type PhotoStep,
  settles,
  shownFields,
  StepFields,
} from "./StepFields";
import { hearLate, holdTyped, sentTyped, takeTyped } from "./carried";
import { useNoLongerSo } from "./use-no-longer-so";
import { write } from "./write";

const JUDGED = `${BASE}judged`;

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
  const left = values.damages && putDamages(form, values.damages);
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
  if (left)
    toast.warning(
      `No se pudo pasar a esta recepción: ${left.replaceAll("\n", "; ")}. Márquelo de nuevo.`,
    );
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
  back,
  lastKm,
  lastReported,
  stop,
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
  // «Atrás»'s step: a move, as the list's.
  back: number;
  // The vehicle's last reading and report, with their dates as the page wrote them.
  lastKm: { km: number; at: string } | null;
  lastReported: { text: string; at: string } | null;
  // What stops the step now, whatever its fields hold (stopOf).
  stop: string | null;
  // Step 5's drawing, by the vehicle's type, and the saved marks it has no zone for.
  drawing: Drawing;
  damagesLeft: number;
  photos?: PhotoStep;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(saveStepAction, hearLate),
    kept.answer,
  );
  // An answer whose typed values were let go (drawn again from another save): neither the fields nor its problems follow it.
  const [dropped, setDropped] = useState<unknown>(null);
  const standing = state === dropped ? null : state;
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    standing,
    linked,
    STEP_PROBLEM,
  );
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  // The button that sent the step last (a step of the list, «Atrás», «Seguir»): «Guardar lo mío» sends it again.
  const last = useRef<HTMLElement | null>(null);
  const onward = useRef<HTMLButtonElement>(null);
  // «Guardar y salir» (KeptForm's prompt, F2-I3): the step saves as a move, then the page goes there.
  const leaveTo = useRef<string | null>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const saveAndLeave = useCallback((to: string) => {
    leaveTo.current = to;
    form.current?.requestSubmit(leaveButton.current);
  }, []);
  useEffect(() => {
    kept.saveFirst(saveAndLeave);
    return () => kept.saveFirst(null);
  }, [kept, saveAndLeave]);
  useEffect(() => {
    const to = leaveTo.current;
    if (!to || !state) return;
    if (state.ok) {
      kept.saved();
      router.push(to);
    } else if (!state.rowChanged) leaveTo.current = null;
  }, [state, kept, router]);
  const fields = useRef<HTMLFieldSetElement>(null);
  // Typed over an older save than the page's: a draft back from a reload, or a field refused before the scripts (docs/forms.md, "Someone else's save").
  const [from] = useState(
    () => kept.from ?? (state?.ok === false ? state.values : undefined) ?? {},
  );
  const [older] = useState(() => {
    const was = baseIn<StepValues>(from, STEP_FIELDS[step]);
    return was && !sameStep(step, was, initial)
      ? { revision: Number(from.revision), initial: { ...NO_VALUES, ...was } }
      : null;
  });
  // The saved draft the fields were drawn from; a newer one waits while something here is unsaved.
  const [base, setBase] = useState(older ?? { revision, initial });
  // Quiet: nothing typed, the cursor in the fields; drawn once it leaves them, a notice once something is typed.
  const [waiting, setWaiting] = useState<{
    revision: number;
    initial: StepValues;
    other: Other;
    quiet: boolean;
  } | null>(
    older && {
      revision,
      initial,
      other: otherOf(updatedBy, me),
      quiet: false,
    },
  );
  const [updated, setUpdated] = useState<Other | null>(null);
  const [comparing, setComparing] = useState<StepValues | null>(null);
  // «Guardar lo mío»: the revision it saves over, sent with replace and stay.
  const [replacing, setReplacing] = useState<number | null>(null);
  // Refused for itself over that save: each part offers what it leaves, while these fields stay.
  const [judged, setJudged] = useState<
    { over: unknown; damages: string } | undefined
  >(
    older && JUDGED in from
      ? { over: older, damages: from[JUDGED] }
      : undefined,
  );
  // The damages taken off leave the draft a reload brings back too.
  useEffect(() => {
    if (judged) kept.changed();
  }, [judged, kept]);
  const [drawn, setDrawn] = useState(0);
  // The drawing the step opened with: another since is the vehicle's type changed under the person.
  const [opened] = useState(drawing);
  const sent = standing?.ok === false ? standing.values : undefined;
  const v = asSent(base.initial, sent, STEP_FIELDS[step]);
  // On with someone saved, with a problem at its fields, or as it was sent.
  const brought = sent
    ? sent[BROUGHT] === "1"
    : !!(base.initial.broughtByName || base.initial.broughtByPhone);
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
  // In the step's fields, or in a panel of theirs (a part's editor, drawn outside the form).
  const within = (el: Element | null) =>
    !!el &&
    (!!fields.current?.contains(el) || !!el.closest("[data-step-fields]"));
  // As saved: nothing chosen or typed, a part's note without its damage neither.
  const untouched = () =>
    sameStep(step, valuesIn(form.current), base.initial) &&
    !notedAlone(form.current);
  // Someone is on the step's fields: the cursor in them, or a part's editor open.
  const editing = (el: Element | null) =>
    within(el) || !!document.querySelector("[data-zone-editor]");
  // What someone saved is what is here: the newer revision, and nothing to choose or save.
  const settled = (newer: { revision: number; initial: StepValues }) => {
    if (!sameStep(step, valuesIn(form.current), newer.initial)) return false;
    setBase(newer);
    setWaiting(null);
    setComparing(null);
    // A part's note without its damage is in neither, and still unsaved.
    if (!notedAlone(form.current)) kept.saved();
    return true;
  };
  // A draft typed over an older save is back in its fields.
  const returned = useEffectEvent(() => {
    if (kept.waiting && waiting) settled(waiting);
  });
  useLayoutEffect(() => returned(), [kept.waiting]);
  // Another save of this draft reached the page (a live update, or a refused one).
  const arrived = useEffectEvent(() => {
    if (revision === base.revision || revision === waiting?.revision) return;
    const other = otherOf(updatedBy, me);
    if (settled({ revision, initial })) return;
    if (sameStep(step, initial, base.initial)) {
      // Nothing of this step changed: the same fields, the newer revision.
      setBase({ revision, initial });
      setWaiting(null);
      setComparing(null);
      return;
    }
    const quiet = untouched();
    // The cursor in one of its fields is someone editing: drawn again, the field would go from under it.
    if (quiet && !editing(document.activeElement)) {
      draw({ revision, initial });
      setUpdated(updatedBy?.id === me ? null : other);
      return;
    }
    setUpdated(null);
    setWaiting({ revision, initial, other, quiet });
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read off the fields, before the notice is painted
  useLayoutEffect(() => arrived(), [revision]);
  // A save refused because another came first: the choice, at once, with what was sent.
  const [answer, setAnswer] = useState(state);
  if (state !== answer) {
    setAnswer(state);
    setReplacing(null);
    if (state?.ok) setJudged(undefined);
    if (state?.ok === false && state.rowChanged) {
      setComparing(meant(state.values ?? {}));
      if (waiting?.quiet) setWaiting({ ...waiting, quiet: false });
    } else if (state?.ok === false && state.fieldErrors) {
      setComparing(null);
      if (replacing !== null && replacing === waiting?.revision)
        setJudged({ over: base, damages: waiting.initial.damages });
    }
  }
  // A refusal is said once (docs/forms.md, "A step's own rule"): by its dialog, or by its toast, whatever a later save brings.
  const [saidBy, setSaidBy] = useState<{ answer: unknown; dialog: boolean }>();
  const said = saidBy?.answer === state ? saidBy : undefined;
  const changed = state?.ok === false && !!state.rowChanged;
  // Another save is on the page and not read yet: `arrived` tells whether there is something to choose.
  const unread = revision !== base.revision && revision !== waiting?.revision;
  const asked = changed && !unread && !!waiting && !!comparing;
  // Let go, a field's problem has nothing to say; another's (someone else saved, no connection) still does.
  const noLongerSo = useNoLongerSo(state, stop);
  const moot =
    // An earlier step answered since, or the owner changed: by someone else, or here.
    noLongerSo || (state?.ok === false && !standing && !!state.fieldErrors);
  const live = useHydrated();
  const refused =
    state !== answer ||
    moot ||
    asked ||
    said?.dialog ||
    (changed && unread && !said)
      ? null
      : refusalToast(state, shownFields(state, live));
  if (state === answer && (asked ? !said?.dialog : refused && !said))
    setSaidBy({ answer: state, dialog: asked });
  // Answered, what the toast says goes with it (docs/forms.md, "A step's own rule").
  const settle = (e: React.FormEvent<HTMLFormElement>) => {
    if (settles(fieldOf(e), errors, refused?.text)) toast.dismiss("recepcion");
    onChange(e);
  };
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
    leaveTo.current = null;
    // Nothing of this person's is left to try again.
    toast.dismiss("recepcion");
    if (waiting) draw(waiting);
  };
  const typed = () => {
    if (waiting?.quiet && !untouched())
      setWaiting({ ...waiting, quiet: false });
  };
  const left = (e: React.FocusEvent) => {
    if (!waiting?.quiet || editing(e.relatedTarget)) return;
    if (!untouched()) return setWaiting({ ...waiting, quiet: false });
    draw(waiting);
    setUpdated(updatedBy?.id === me ? null : waiting.other);
  };
  const mineOver = () => {
    if (!waiting) return;
    flushSync(() => setReplacing(waiting.revision));
    mineSent.current = true;
    form.current?.requestSubmit(
      last.current?.isConnected ? last.current : undefined,
    );
  };
  // A move with nothing changed here opens the step, writing nothing; any send waits for the one on its way.
  const sending = (e: React.FormEvent<HTMLFormElement>) => {
    const by = (e.nativeEvent as SubmitEvent).submitter;
    if (pending) {
      // «Guardar y salir» dropped here never leaves after another send on its way; a leave on its way takes the newer address.
      if (by === leaveButton.current && last.current !== leaveButton.current)
        leaveTo.current = null;
      return e.preventDefault();
    }
    last.current = by;
    if (by !== leaveButton.current) leaveTo.current = null;
    const to =
      by?.getAttribute("name") === MOVE ? by.getAttribute("value") : null;
    if (to && replacing === null && untouched()) {
      e.preventDefault();
      router.push(stepHref(receptionId, Number(to)));
      return;
    }
    sentTyped(receptionId);
  };

  return (
    <form
      ref={form}
      id={STEP_FORM}
      action={submit}
      onInput={(e) => {
        settle(e);
        typed();
        hold();
      }}
      onChange={settle}
      onPaste={onPaste}
      onSubmit={sending}
      className="grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="recepcion" stamp={state} />
      ) : (
        state && <ToastGone id="recepcion" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="revision" value={replacing ?? base.revision} />
      {/* The step as drawn, or as the comparison shows it: the server tells another step's save from a conflict. */}
      {STEP_FIELDS[step].map((f) => (
        <input
          key={f}
          type="hidden"
          name={`${BASE}${f}`}
          value={(replacing !== null && waiting ? waiting : base).initial[f]}
        />
      ))}
      {/* What the parts offer goes with a draft a reload brings back. */}
      {judged?.over === base && (
        <input type="hidden" name={JUDGED} value={judged.damages} />
      )}
      {replacing !== null && (
        <>
          <input type="hidden" name="replace" value="1" />
          <input type="hidden" name="stay" value="1" />
        </>
      )}
      <input type="hidden" name="formToken" value={formToken} />
      <button
        ref={leaveButton}
        type="submit"
        name={LEAVE}
        value="1"
        formNoValidate
        hidden
        tabIndex={-1}
      />
      <ArrivingNotice>
        {waiting && !waiting.quiet && (!kept.from || kept.waiting) ? (
          <Notice
            tone="warning"
            title={`${waiting.other.name} guardó este paso mientras usted escribía`}
          >
            <span className="grid justify-items-start gap-3">
              <span>Lo que usted escribió sigue aquí; no se cambió nada.</span>
              <SeeChanges
                onOpen={() => {
                  if (settled(waiting)) onward.current?.focus();
                  else setComparing(valuesIn(form.current));
                }}
              />
            </span>
          </Notice>
        ) : (
          updated && <Notice>{updated.name} actualizó este paso.</Notice>
        )}
      </ArrivingNotice>
      {waiting && comparing && (
        <ConflictDialog
          open
          onOpenChange={(open) => !open && setComparing(null)}
          other={waiting.other}
          title={`${waiting.other.name} guardó este paso mientras usted escribía`}
          rows={stepRows(
            differing(step, waiting.initial, comparing),
            waiting.initial,
            comparing,
          )}
          saving={pending}
          opener={() =>
            // Never the hidden ones: «Guardar y salir»'s, Enter's.
            last.current?.closest("[hidden], [aria-hidden=true]")
              ? onward.current
              : (last.current ?? onward.current)
          }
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
          judged={judged?.over === base ? judged.damages : undefined}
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
        <Button
          type="submit"
          name={MOVE}
          value={back}
          formNoValidate
          variant="outline"
          size="lg"
          pending={pending}
          className="px-5"
        >
          <ArrowLeft aria-hidden="true" weight="bold" />
          Atrás
        </Button>
        <Button
          ref={onward}
          type="submit"
          size="lg"
          pending={pending}
          className="flex-1"
        >
          {pending ? "Guardando…" : "Seguir"}
          {!pending && <ArrowRight aria-hidden="true" weight="bold" />}
        </Button>
      </ActionBar>
    </form>
  );
}
