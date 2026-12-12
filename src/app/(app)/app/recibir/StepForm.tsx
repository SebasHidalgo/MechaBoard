"use client";

import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useActionState, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { groupLegendClass, legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Textarea } from "@/components/ui/textarea";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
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
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { ActionBar } from "./ActionBar";
import { saveStepAction } from "./actions";

const FIELDS = [
  "broughtByName",
  "broughtByPhone",
  "reported",
  "odometer",
  "fuel",
] as const;
type Field = (typeof FIELDS)[number];
export type StepValues = Record<Field, string>;

const PHONE = { kind: "phone", world: true } as const;
const KM = { kind: "km" } as const;

// Steps 2 to 4 of a reception (F2-F; docs/f2.md, R8): one main action, «Seguir», which saves the draft on the server.
export function StepForm({
  shopId,
  receptionId,
  step,
  revision,
  formToken,
  initial,
  backHref,
  lastKm,
  lastReported,
  children,
}: {
  shopId: string;
  receptionId: string;
  step: 2 | 3 | 4;
  // The draft as the page showed it: a save from a page left behind is refused.
  revision: number;
  formToken: string;
  initial: StepValues;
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
  const sent = state?.ok === false ? state.values : undefined;
  const v: StepValues = sent ? { ...initial, ...sent } : initial;
  const refused = refusalToast(state, FIELDS);
  const live = useHydrated();
  const [reported, setReported] = useState(v.reported);
  const [km, setKm] = useState(v.odometer);
  // The saved draft the fields were drawn from: a newer one, with no answer holding what was typed, draws them again (a step shown again after a save).
  const [drawn, setDrawn] = useState(revision);
  if (revision !== drawn && !sent) {
    setDrawn(revision);
    setReported(initial.reported);
    setKm(initial.odometer);
  }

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
      action={submit}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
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
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="formToken" value={formToken} />
      {children}
      <fieldset key={drawn} disabled={pending} className="grid gap-6">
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
