"use client";

import { useId, useRef, useState } from "react";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Notice } from "@/components/ui/notice";
import { OptionButton, OptionTiles } from "@/components/ui/option-tiles";
import { Textarea } from "@/components/ui/textarea";
import {
  belongingFields,
  belongingsFrom,
  belongingsText,
  saysBelongingError,
  typedBelongings,
} from "@/lib/belongings";
import {
  damageFields,
  damagesFrom,
  damagesText,
  type Drawing,
  isDamageField,
  typedDamages,
} from "@/lib/damage";
import {
  BROUGHT_BY_MAX,
  FUEL_UNREADABLE,
  ODOMETER_UNREADABLE,
  REPORT_SHORTCUTS,
  REPORTED_MAX,
  STEP_PROBLEM,
  toggleShortcut,
} from "@/lib/reception";
import type { ShownPhoto } from "@/lib/photos";
import { NO_VALUES, type FormStep, type StepValues } from "@/lib/step-values";
import { useHydrated } from "@/lib/use-hydrated";
import { BelongingFields } from "./BelongingFields";
import { DamageFields } from "./DamageFields";
import { PhotoFields } from "./PhotoFields";
import { ReadingFields } from "./ReadingFields";

// «Lo trae otra persona», step 2's switch: off, its fields are not sent as anyone's (F2-F4).
export const BROUGHT = "broughtBy";
const PHONE = { kind: "phone", world: true } as const;

/** What a sent step means, as the server reads it: the switch off, no one brings it; the zones' fields are the marks, the items' the list. */
export const meant = (sent: Record<string, string>): StepValues => ({
  ...NO_VALUES,
  ...sent,
  ...(sent[BROUGHT] !== "1" && { broughtByName: "", broughtByPhone: "" }),
  damages: damagesText(typedDamages(sent)),
  belongings: belongingsText(typedBelongings(sent)),
});
/** The other way: a step's values as its fields hold them. */
export const asFields = (v: StepValues): Record<string, string> => ({
  ...v,
  ...damageFields(damagesFrom(v.damages)),
  ...belongingFields(belongingsFrom(v.belongings)),
  ...((v.broughtByName || v.broughtByPhone) && { [BROUGHT]: "1" }),
});

// The steps' own fields, each with a place for its problem.
const FIELDS = [
  "broughtByName",
  "broughtByPhone",
  "reported",
  "odometer",
  ODOMETER_UNREADABLE,
  "fuel",
  FUEL_UNREADABLE,
  "belongingsNote",
  "photosNoneReason",
] as const;
type Field = (typeof FIELDS)[number];

// A reading and its «none» settle each other's problem; the steps' own rules any change settles (STEP_PROBLEM).
export const LINKED = {
  odometer: [ODOMETER_UNREADABLE],
  [ODOMETER_UNREADABLE]: ["odometer"],
  fuel: [FUEL_UNREADABLE],
  [FUEL_UNREADABLE]: ["fuel"],
};

/** The problems said at a field: the list's with a place; the zones' only before the scripts (the drawing has no place for them). */
export const shownFields = (
  state: { ok: boolean; fieldErrors?: Partial<Record<string, string>> } | null,
  live: boolean,
) => [
  ...FIELDS,
  ...Object.keys((state?.ok === false && state.fieldErrors) || {}).filter(
    (f) => saysBelongingError(f) || (!live && isDamageField(f)),
  ),
];

/** Step 7's photos and what they are taken for (F2-I). */
export type PhotoStep = {
  shopId: string;
  receptionId: string;
  photos: ShownPhoto[];
  marks: { zone: string; label: string }[];
  moto: boolean;
};

/** Steps 2 to 7's fields (R8), a draft's step and a received reception's correction alike (F2-H2). */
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
  photos,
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
  photos?: PhotoStep;
}) {
  const live = useHydrated();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const words = useRef<HTMLTextAreaElement>(null);
  const [reported, setReported] = useState(v.reported);
  const field = (name: Field, hint = false) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && id(`${name}-error`), hint && id(`${name}-hint`)]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: Field) =>
    errors[name] && (
      <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
    );
  // A shortcut writes its sentence into the text, as a person would type it, so the draft and the leave prompt see it.
  const shortcut = (label: string) => {
    const el = words.current;
    if (!el) return;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set?.call(el, toggleShortcut(el.value, label));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <>
      {step === 2 && (
        <div className="group/brought grid gap-4 border-t-2 border-border-subtle pt-5">
          <label
            htmlFor={id(BROUGHT)}
            className="flex min-h-tap-lg w-full cursor-pointer items-center justify-between gap-4 rounded-control border-2 border-border-strong bg-surface-raised px-4 active:bg-surface-sunken has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <span className="grid gap-0.5 py-2">
              <span className="font-bold">Lo trae otra persona</span>
              <span className="text-app-meta text-ink-muted">
                El dueño sigue siendo el cliente.
              </span>
            </span>
            <input
              id={id(BROUGHT)}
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
                htmlFor={id("broughtByName")}
                className="text-app-label font-bold"
              >
                Nombre de quien lo trae
              </label>
              <Input
                id={id("broughtByName")}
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
                htmlFor={id("broughtByPhone")}
                className="text-app-label font-bold"
              >
                Su teléfono
              </label>
              <MaskedInput
                id={id("broughtByPhone")}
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
                id={id("broughtByPhone-hint")}
                className="text-app-label text-ink-muted"
              >
                Opcional; si lo escribe, va con el nombre.
              </p>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div
          data-step-missing={!!errors[STEP_PROBLEM] || undefined}
          className="grid gap-4"
        >
          {/* Drawn with the page, off until its scripts run: they move nothing (F2-J5). */}
          <fieldset disabled={!live} className="grid gap-2 noscript:hidden">
            <legend className={legendClass}>Toque lo que reporta</legend>
            <OptionTiles>
              {REPORT_SHORTCUTS.map((s) => (
                <OptionButton
                  key={s}
                  pressed={reported
                    .split(/(?<=\.)\s+/)
                    .some((p) => p.trim() === `${s}.`)}
                  onClick={() => shortcut(s)}
                >
                  {s}
                </OptionButton>
              ))}
            </OptionTiles>
          </fieldset>
          <div className="grid gap-1.5">
            <label
              htmlFor={id("reported")}
              className="text-app-label font-bold"
            >
              Lo que dice el cliente
            </label>
            <Textarea
              ref={words}
              id={id("reported")}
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
              <p
                id={id("reported-hint")}
                className="text-app-label text-ink-muted"
              >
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

      {step === 7 && photos && (
        <PhotoFields
          {...photos}
          none={v.photosNone === "1"}
          savedNone={saved.photosNone === "1"}
          reason={v.photosNoneReason}
          errors={errors}
        />
      )}

      {step === 4 && (
        <ReadingFields
          values={v}
          errors={errors}
          setProblem={setProblem}
          lastKm={lastKm}
        />
      )}
    </>
  );
}
