"use client";

import { Check, GasPump, Warning } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Notice } from "@/components/ui/notice";
import { Textarea } from "@/components/ui/textarea";
import {
  BELONGING_ITEMS,
  belongingFields,
  belongingsFrom,
  itemField,
  NOTHING_LEFT,
  OTHER_TEXT,
  saysBelongingError,
} from "@/lib/belongings";
import {
  damageFields,
  damagesFrom,
  type Drawing,
  DRAWINGS,
  isDamageField,
  kindField,
  NO_DAMAGE,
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
import type { FormStep, StepValues } from "@/lib/step-values";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { BelongingFields } from "./BelongingFields";
import { DamageFields } from "./DamageFields";

// «Lo trae otra persona», step 2's switch: off, its fields are not sent as anyone's (F2-F4).
export const BROUGHT = "broughtBy";
const PHONE = { kind: "phone", world: true } as const;
const KM = { kind: "km" } as const;

// The steps' own fields, each with a place for its problem.
export const FIELDS = [
  "broughtByName",
  "broughtByPhone",
  "reported",
  "odometer",
  "fuel",
  "belongingsNote",
] as const;
type Field = (typeof FIELDS)[number];

// A choice that settles another field's problem: a mark, «Sin daños visibles»'s; an item, «No deja nada»'s.
export const LINKED = Object.fromEntries([
  ...[...new Set(Object.values(DRAWINGS).flat())].map((z) => [
    kindField(z),
    [NO_DAMAGE],
  ]),
  ...BELONGING_ITEMS.map((i) => [itemField(i.id), [NOTHING_LEFT]]),
  [OTHER_TEXT, [NOTHING_LEFT]],
]);

/** The problems said at a field: the list's with a place; the zones' only before the scripts (the drawing has no place for them), «Sin daños visibles» always. */
export const shownFields = (
  state: { ok: boolean; fieldErrors?: Partial<Record<string, string>> } | null,
  live: boolean,
) => [
  ...FIELDS,
  ...Object.keys((state?.ok === false && state.fieldErrors) || {}).filter(
    (f) => saysBelongingError(f) || (live ? f === NO_DAMAGE : isDamageField(f)),
  ),
];

/** Steps 2 to 6's fields (R8), a draft's step and a received reception's correction alike (F2-H2). */
export function StepFields({
  step,
  values: v,
  brought,
  sent,
  saved,
  errors,
  setProblem,
  drawing,
  opened = drawing,
  damagesLeft = 0,
  lastKm,
  lastReported,
}: {
  step: FormStep;
  // What the fields start with: as saved, or as sent and refused.
  values: StepValues;
  brought: boolean;
  sent: Record<string, string> | undefined;
  saved: StepValues;
  errors: Partial<Record<string, string>>;
  setProblem: (name: string, problem: string | null) => void;
  // Step 5's drawing; the one the step opened with, and the saved marks it has no zone for (a draft's type changed).
  drawing: Drawing;
  opened?: Drawing;
  damagesLeft?: number;
  // The vehicle's last reading and report, with their dates as the page wrote them.
  lastKm: { km: number; at: string } | null;
  lastReported: { text: string; at: string } | null;
}) {
  const live = useHydrated();
  const [reported, setReported] = useState(v.reported);
  const [km, setKm] = useState(v.odometer);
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
    <>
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
              El dibujo es otro ahora: lo marcado en partes que este no tiene ya
              no está. Revise los daños antes de seguir.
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
            fields={sent ?? damageFields(damagesFrom(saved.damages))}
            errors={errors}
          />
        </div>
      )}

      {step === 6 && (
        <BelongingFields
          fields={sent ?? belongingFields(belongingsFrom(saved.belongings))}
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
    </>
  );
}
