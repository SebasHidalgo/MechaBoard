"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  GasPump,
  Warning,
} from "@phosphor-icons/react/dist/ssr";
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
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { MaskedInput } from "@/components/ui/masked-input";
import { Textarea } from "@/components/ui/textarea";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import {
  BELONGING_ITEMS,
  belongingFields,
  belongingsFrom,
  belongingsText,
  saysBelongingError,
  itemField,
  NOTHING_LEFT,
  OTHER_TEXT,
  typedBelongings,
} from "@/lib/belongings";
import {
  damageFields,
  damagesFrom,
  damagesText,
  type Drawing,
  DRAWINGS,
  isDamageField,
  kindField,
  NO_DAMAGE,
  typedDamages,
} from "@/lib/damage";
import {
  BROUGHT_BY_MAX,
  FUEL_LEVELS,
  KM_JUMP,
  kmOf,
  kmShown,
  REPORT_SHORTCUTS,
  REPORTED_MAX,
  toggleShortcut,
} from "@/lib/reception";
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
import { cn } from "@/lib/utils";
import { ActionBar } from "./ActionBar";
import { saveStepAction } from "./actions";
import {
  BelongingFields,
  belongingsIn,
  putBelongings,
} from "./BelongingFields";
import { ConflictDialog } from "./ConflictDialog";
import { DamageFields, damagesIn, putDamages } from "./DamageFields";
import { holdTyped, sentTyped, takeTyped } from "./carried";

const FIELDS = [
  "broughtByName",
  "broughtByPhone",
  "reported",
  "odometer",
  "fuel",
  "belongingsNote",
] as const;
type Field = (typeof FIELDS)[number];

// «Lo trae otra persona», step 2's switch: off, its fields are not sent as anyone's (F2-F4).
const BROUGHT = "broughtBy";
// What a sent step means, as the server reads it: the switch off, no one brings it; the zones' fields are the marks, the items' the list.
const meant = (values: Record<string, string> | undefined) =>
  values && {
    ...values,
    ...(values[BROUGHT] !== "1" && { broughtByName: "", broughtByPhone: "" }),
    damages: damagesText(typedDamages(values)),
    belongings: belongingsText(typedBelongings(values)),
  };
// A choice that settles another field's problem: a mark, «Sin daños visibles»'s; an item, «No deja nada»'s.
const LINKED = Object.fromEntries([
  ...[...new Set(Object.values(DRAWINGS).flat())].map((z) => [
    kindField(z),
    [NO_DAMAGE],
  ]),
  ...BELONGING_ITEMS.map((i) => [itemField(i.id), [NOTHING_LEFT]]),
  [OTHER_TEXT, [NOTHING_LEFT]],
]);
const broughtOn = (form: HTMLFormElement | null) => {
  const f = form?.elements.namedItem(BROUGHT);
  return f instanceof HTMLInputElement && f.checked;
};

// What the form holds now, disabled or not (a save in flight disables it).
function valuesIn(form: HTMLFormElement | null): StepValues {
  const get = (name: Field) => {
    const f = form?.elements.namedItem(name);
    return f && "value" in f ? String(f.value) : "";
  };
  const brought = (name: Field) => (broughtOn(form) ? get(name) : "");
  return {
    broughtByName: brought("broughtByName"),
    broughtByPhone: brought("broughtByPhone"),
    reported: get("reported"),
    odometer: get("odometer"),
    fuel: get("fuel"),
    damages: damagesIn(form),
    belongings: belongingsIn(form),
    belongingsNote: get("belongingsNote"),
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

const PHONE = { kind: "phone", world: true } as const;
const KM = { kind: "km" } as const;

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
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(saveStepAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    LINKED,
  );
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
  const v: StepValues = sent ? { ...base.initial, ...sent } : base.initial;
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
  const shown = [
    ...FIELDS,
    ...Object.keys((state?.ok === false && state.fieldErrors) || {}).filter(
      (f) =>
        saysBelongingError(f) || (live ? f === NO_DAMAGE : isDamageField(f)),
    ),
  ];
  const refused = conflict ? null : refusalToast(state, shown);
  const [reported, setReported] = useState(v.reported);
  const [km, setKm] = useState(v.odometer);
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
    setReported(next.initial.reported);
    setKm(next.initial.odometer);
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

  const field = (name: Field, hint = false) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && `${name}-error`, hint && `${name}-hint`]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: Field) =>
    errors[name] && (
      <FieldError id={`${name}-error`}>{errors[name]}</FieldError>
    );

  // A shortcut writes its sentence into the text, as a person would type it, so the draft and the leave prompt see it.
  const shortcut = (label: string) => {
    const el = document.getElementById("reported");
    if (!(el instanceof HTMLTextAreaElement)) return;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(el, toggleShortcut(el.value, label));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const typedKm = kmOf(km);
  const read = typedKm !== null && !Number.isNaN(typedKm) ? typedKm : null;
  const lower = lastKm && read !== null && read < lastKm.km;
  const jump = lastKm && read !== null && read - lastKm.km > KM_JUMP;

  return (
    <form
      ref={form}
      action={submit}
      onInput={(e) => {
        onChange(e);
        typed();
        hold();
      }}
      onChange={onChange}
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
        {step === 2 && (
          <div className="group/brought grid gap-4 border-t-2 border-border-subtle pt-5">
            <label
              htmlFor={BROUGHT}
              className="flex min-h-tap-lg w-full cursor-pointer items-center justify-between gap-4 rounded-control border-2 border-border-strong bg-surface-raised px-4 active:bg-surface-sunken has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
            >
              <span className="grid gap-0.5 py-2">
                <span className="font-bold">Lo trae otra persona</span>
                <span className="text-app-meta text-ink-muted">
                  El dueño sigue siendo el cliente.
                </span>
              </span>
              <input
                id={BROUGHT}
                type="checkbox"
                role="switch"
                name={BROUGHT}
                value="1"
                defaultChecked={
                  brought || !!(errors.broughtByName || errors.broughtByPhone)
                }
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="relative h-8 w-14 shrink-0 rounded-pill border-2 border-border-strong bg-surface-sunken transition-colors duration-(--duration-fast) peer-checked:bg-surface-inverse"
              >
                <span className="absolute top-0.5 left-0.5 size-6 rounded-pill border-2 border-border-strong bg-surface-raised transition-[left] duration-(--duration-fast) ease-standard group-has-checked/brought:left-6.5" />
              </span>
            </label>
            {/* Shown while the switch is on, before the scripts too. */}
            <div className="hidden gap-x-4 gap-y-6 group-has-checked/brought:grid sm:grid-cols-2">
              <div className="grid content-start gap-1.5">
                <label
                  htmlFor="broughtByName"
                  className="text-app-label font-bold"
                >
                  Nombre de quien lo trae
                </label>
                <Input
                  id="broughtByName"
                  name="broughtByName"
                  autoComplete="off"
                  autoCapitalize="words"
                  defaultValue={v.broughtByName}
                  maxLength={BROUGHT_BY_MAX}
                  {...field("broughtByName")}
                />
                {err("broughtByName")}
              </div>
              <div className="grid content-start gap-1.5">
                <label
                  htmlFor="broughtByPhone"
                  className="text-app-label font-bold"
                >
                  Su teléfono
                </label>
                <MaskedInput
                  id="broughtByPhone"
                  name="broughtByPhone"
                  format={PHONE}
                  autoComplete="off"
                  defaultValue={v.broughtByPhone}
                  placeholder="Ej.: 8888-1234"
                  className="numeric"
                  onProblem={(p) => setProblem("broughtByPhone", p)}
                  {...field("broughtByPhone", true)}
                />
                {err("broughtByPhone")}
                <p
                  id="broughtByPhone-hint"
                  className="text-app-label text-ink-muted"
                >
                  Opcional; si lo escribe, va con el nombre.
                </p>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="grid gap-4">
            {live && (
              <fieldset className="grid gap-2">
                <legend className={legendClass}>Toque lo que reporta</legend>
                <div className="flex flex-wrap gap-2">
                  {REPORT_SHORTCUTS.map((s) => {
                    const on = reported
                      .split(/(?<=\.)\s+/)
                      .some((p) => p.trim() === `${s}.`);
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={on}
                        onClick={() => shortcut(s)}
                        className={cn(
                          "inline-flex min-h-tap cursor-pointer items-center justify-center gap-1.5 rounded-pill border-2 px-4 font-bold transition-colors duration-(--duration-fast) ease-standard select-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                          on
                            ? "border-border-strong bg-surface-inverse text-ink-inverse"
                            : "border-border-field bg-surface-raised hover:border-border-strong active:bg-surface-sunken",
                        )}
                      >
                        {on && (
                          <Check
                            aria-hidden="true"
                            weight="bold"
                            className="size-4.5 shrink-0"
                          />
                        )}
                        {s}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
            <div className="grid gap-1.5">
              <label htmlFor="reported" className="text-app-label font-bold">
                Lo que dice el cliente
              </label>
              <Textarea
                id="reported"
                name="reported"
                rows={5}
                className="min-h-36"
                defaultValue={v.reported}
                maxLength={REPORTED_MAX}
                placeholder="Ej.: Chilla al frenar en bajada; la luz del ABS se enciende a ratos."
                onChange={(e) => setReported(e.currentTarget.value)}
                {...field("reported", !!lastReported)}
              />
              {err("reported")}
              {lastReported && (
                <p id="reported-hint" className="text-app-label text-ink-muted">
                  La última vez ({lastReported.at}): «{lastReported.text}»
                </p>
              )}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="grid gap-5">
            {damagesLeft === 0 && drawing !== opened && (
              <Notice tone="warning" title="El tipo del vehículo cambió">
                El dibujo es otro ahora: lo marcado en partes que este no tiene
                ya no está. Revise los daños antes de seguir.
              </Notice>
            )}
            {damagesLeft > 0 && (
              <Notice tone="warning" title="El tipo del vehículo cambió">
                {damagesLeft === 1
                  ? "Un daño marcado antes era de una parte que este dibujo no tiene. Si sigue ahí, márquelo de nuevo: al guardar este paso queda solo lo de este dibujo."
                  : `${damagesLeft} daños marcados antes eran de partes que este dibujo no tiene. Si siguen ahí, márquelos de nuevo: al guardar este paso queda solo lo de este dibujo.`}
              </Notice>
            )}
            <DamageFields
              drawing={drawing}
              fields={sent ?? damageFields(damagesFrom(base.initial.damages))}
              errors={errors}
            />
          </div>
        )}

        {step === 6 && (
          <BelongingFields
            fields={
              sent ?? belongingFields(belongingsFrom(base.initial.belongings))
            }
            note={v.belongingsNote}
            errors={errors}
          />
        )}

        {step === 4 && (
          <div className="grid gap-7">
            <div className="grid gap-1.5 sm:max-w-sm">
              <label htmlFor="odometer" className="text-app-label font-bold">
                Kilometraje
              </label>
              <div className="relative">
                <MaskedInput
                  id="odometer"
                  name="odometer"
                  format={KM}
                  autoComplete="off"
                  defaultValue={v.odometer}
                  placeholder="Ej.: 45 300"
                  className="min-h-tap-lg pr-14 plate-text text-app-title"
                  onChange={(e) => setKm(e.currentTarget.value)}
                  onProblem={(p) => setProblem("odometer", p)}
                  {...field("odometer", true)}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 font-bold text-ink-muted"
                >
                  km
                </span>
              </div>
              {err("odometer")}
              <p id="odometer-hint" className="text-app-label text-ink-muted">
                {lastKm ? (
                  <>
                    Última vez:{" "}
                    <span className="numeric font-bold text-ink">
                      {kmShown(lastKm.km)}
                    </span>{" "}
                    ({lastKm.at}).
                  </>
                ) : (
                  "Primera visita: no hay lectura anterior."
                )}
              </p>
              <div role="status" className="empty:hidden">
                {lastKm && read !== null && (lower || jump) && (
                  <p className="flex items-start gap-2 rounded-control border-2 border-warning bg-warning-soft px-3 py-2.5 text-app-label">
                    <Warning
                      aria-hidden="true"
                      weight="bold"
                      className="mt-0.5 size-4.5 shrink-0 text-warning"
                    />
                    <span>
                      {lower
                        ? `Es menos que la última vez (${kmShown(lastKm.km)}). Revise el número; si cambiaron el tablero, siga.`
                        : `Son ${kmShown(read - lastKm.km)} más que la última vez. Revise que no sobre un número.`}
                    </span>
                  </p>
                )}
              </div>
            </div>
            <fieldset className="grid gap-3" {...field("fuel")}>
              <legend className="mb-3 flex items-center gap-2 text-app-label font-bold">
                <GasPump aria-hidden="true" weight="bold" className="size-5" />
                Combustible
              </legend>
              <div className="grid grid-cols-5 overflow-hidden rounded-control border-2 border-border-strong">
                {FUEL_LEVELS.map((f) => (
                  <label
                    key={f.value}
                    // The level chosen and every one under it filled, as a gauge reads; no scripts needed.
                    className={cn(
                      "group/level relative grid min-h-18 cursor-pointer place-items-center border-l-2 border-border-strong bg-surface-raised font-bold transition-colors duration-(--duration-fast) first:border-l-0 hover:bg-surface-paper active:bg-surface-sunken has-checked:border-l-border-subtle has-checked:bg-surface-inverse has-checked:text-ink-inverse has-focus-visible:outline-3 has-focus-visible:-outline-offset-4 has-focus-visible:outline-focus [&:has(~label_input:checked)]:border-l-border-subtle [&:has(~label_input:checked)]:bg-surface-inverse [&:has(~label_input:checked)]:text-ink-inverse",
                      f.value === 0 || f.value === 4
                        ? "text-app-label"
                        : "text-app-title",
                    )}
                  >
                    <input
                      type="radio"
                      name="fuel"
                      value={f.value}
                      defaultChecked={v.fuel === String(f.value)}
                      aria-label={f.name}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="decoration-accent decoration-[3px] underline-offset-6 group-has-checked/level:underline"
                    >
                      {f.label}
                    </span>
                  </label>
                ))}
              </div>
              {err("fuel")}
            </fieldset>
          </div>
        )}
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
