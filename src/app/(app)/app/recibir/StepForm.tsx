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
import { groupLegendClass, legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { MaskedInput } from "@/components/ui/masked-input";
import { Textarea } from "@/components/ui/textarea";
import { AnswerToast, ToastGone, toast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import {
  BROUGHT_BY_MAX,
  FUEL_LEVELS,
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
  type Other,
  type StepValues,
} from "@/lib/step-values";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { ActionBar } from "./ActionBar";
import { saveStepAction } from "./actions";
import { ConflictDialog } from "./ConflictDialog";
import { holdTyped, sentTyped, takeTyped } from "./carried";

const FIELDS = [
  "broughtByName",
  "broughtByPhone",
  "reported",
  "odometer",
  "fuel",
] as const;
type Field = (typeof FIELDS)[number];

// What the form holds now, disabled or not (a save in flight disables it).
function valuesIn(form: HTMLFormElement | null): StepValues {
  const get = (name: Field) => {
    const f = form?.elements.namedItem(name);
    return f && "value" in f ? String(f.value) : "";
  };
  return {
    broughtByName: get("broughtByName"),
    broughtByPhone: get("broughtByPhone"),
    reported: get("reported"),
    odometer: get("odometer"),
    fuel: get("fuel"),
  };
}

// Writes values as typing would, so the form, its masks and the leave prompt hear them.
function put(form: HTMLFormElement | null, values: Partial<StepValues>) {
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

// Steps 2 to 4 of a reception (F2-F, R8; shared since F2-F2, docs/realtime.md): «Seguir» saves the draft on the server.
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
  children,
}: {
  shopId: string;
  receptionId: string;
  vehicleId: string;
  step: 2 | 3 | 4;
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
  // What the step shows above its fields (step 2's owner).
  children?: React.ReactNode;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(saveStepAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(state);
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
  // An answer whose typed values were let go («Usar lo de …»): the fields no longer follow it.
  const [dropped, setDropped] = useState<unknown>(null);
  const sent =
    state?.ok === false && state !== dropped ? state.values : undefined;
  const v: StepValues = sent ? { ...base.initial, ...sent } : base.initial;
  // Refused because another save came first, over this step's own fields: the dialog answers, not a toast.
  const conflict =
    state?.ok === false &&
    state.rowChanged &&
    (!!waiting ||
      (!sameStep(step, initial, base.initial) &&
        !sameStep(step, { ...NO_VALUES, ...sent }, initial)));
  const refused = conflict ? null : refusalToast(state, FIELDS);
  const live = useHydrated();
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
    if (quiet && !fields.current?.contains(document.activeElement)) {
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
      setComparing({ ...NO_VALUES, ...state.values });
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
    if (!waiting?.quiet || fields.current?.contains(e.relatedTarget as Node))
      return;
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
  const lower =
    lastKm && typedKm !== null && !Number.isNaN(typedKm) && typedKm < lastKm.km;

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
      {children}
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
          <details
            // Open with what it holds, or with a problem to show at its field.
            open={
              !!(
                v.broughtByName ||
                v.broughtByPhone ||
                errors.broughtByName ||
                errors.broughtByPhone
              ) || undefined
            }
            className="group rounded-control border-2 border-border-strong bg-surface-paper"
          >
            <summary className="flex min-h-tap-lg cursor-pointer items-center gap-3 px-4 font-bold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus">
              Lo trae otra persona
              <span className="ml-auto text-app-label font-normal text-ink-muted group-open:hidden">
                Opcional
              </span>
            </summary>
            <div className="grid gap-x-4 gap-y-6 border-t-2 border-border-subtle p-4 sm:grid-cols-2">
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
          </details>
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
                          "min-h-tap rounded-pill border-2 border-border-strong px-4 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                          on
                            ? "bg-surface-inverse text-ink-inverse"
                            : "bg-surface-raised hover:bg-surface-sunken",
                        )}
                      >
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

        {step === 4 && (
          <>
            <div className="grid gap-1.5 sm:max-w-xs">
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
                  className="min-h-14 pr-12 numeric text-app-heading"
                  onChange={(e) => setKm(e.currentTarget.value)}
                  onProblem={(p) => setProblem("odometer", p)}
                  {...field("odometer", true)}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-bold text-ink-muted"
                >
                  km
                </span>
              </div>
              {err("odometer")}
              <p id="odometer-hint" className="text-app-label text-ink-muted">
                {lastKm
                  ? `Última vez: ${kmShown(lastKm.km)} (${lastKm.at}).`
                  : "Primera visita: no hay lectura anterior."}
              </p>
              {lower && (
                <p
                  role="status"
                  className="rounded-control border-2 border-warning bg-warning-soft px-3 py-2 text-app-label font-bold"
                >
                  Es menos que la última vez ({kmShown(lastKm.km)}). Revise el
                  número; si cambiaron el tablero, siga.
                </p>
              )}
            </div>
            <fieldset className="grid gap-2" {...field("fuel")}>
              <legend className={groupLegendClass}>Combustible</legend>
              <div className="grid grid-cols-5 overflow-hidden rounded-control border-2 border-border-strong">
                {FUEL_LEVELS.map((f) => (
                  <label
                    key={f.value}
                    // The level chosen and every one under it filled, as a gauge reads; no scripts needed.
                    className="relative flex min-h-18 cursor-pointer items-end justify-center border-l-2 border-border-strong bg-surface-raised pb-2 font-bold first:border-l-0 has-checked:bg-surface-inverse has-checked:text-ink-inverse has-focus-visible:outline-3 has-focus-visible:-outline-offset-4 has-focus-visible:outline-focus [&:has(~label_input:checked)]:bg-surface-inverse [&:has(~label_input:checked)]:text-ink-inverse"
                  >
                    <input
                      type="radio"
                      name="fuel"
                      value={f.value}
                      defaultChecked={v.fuel === String(f.value)}
                      aria-label={f.name}
                      className="sr-only"
                    />
                    <span aria-hidden="true">{f.label}</span>
                  </label>
                ))}
              </div>
              {err("fuel")}
            </fieldset>
          </>
        )}
      </fieldset>

      <ActionBar>
        <Link
          href={backHref}
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          <ArrowLeft aria-hidden="true" weight="bold" />
          Atrás
        </Link>
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="flex-1 lg:flex-none"
        >
          {pending ? "Guardando…" : "Seguir"}
          {!pending && <ArrowRight aria-hidden="true" weight="bold" />}
        </Button>
      </ActionBar>
    </form>
  );
}
