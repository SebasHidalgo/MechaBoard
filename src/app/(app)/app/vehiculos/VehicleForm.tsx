"use client";

import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useKept } from "@/components/kept-form";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Select } from "@/components/ui/select";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { YearPicker } from "@/components/ui/year-picker";
import { refusalToast } from "@/lib/answer";
import { LIMITS, isVehicleType, makeFits, modelFits } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import {
  USUAL_CLASSES,
  choiceOf,
  classMisfit,
  firstChoice,
  fitOf,
  fitsClass,
  isPlateChoice,
  movedPlate,
  plateClass,
  prefixOf,
  type PlateChoice,
} from "@/lib/plate-class";
import { staleSafe } from "@/lib/stale-action";
import { useHydrated } from "@/lib/use-hydrated";
import { useFieldErrors } from "@/lib/use-field-errors";
import { fold, vehicleFieldErrors } from "@/lib/vehicle-form";
import {
  COLOR_OPTIONS,
  COMMON_TYPES,
  FUEL_OPTIONS,
  TYPE_OPTIONS,
} from "@/lib/vehicle-options";
import type { Existing } from "@/shared/result";
import { OwnerSlot } from "./OwnerSlot";
import {
  checkPlateAction,
  createVehicleAction,
  modelsAction,
  updateVehicleAction,
} from "./actions";

const FIELDS = [
  "plate",
  "noPlate",
  "type",
  "make",
  "model",
  "year",
  "color",
  "fuel",
  "engine",
  "vin",
] as const;
type Field = (typeof FIELDS)[number];
export type VehicleValues = Record<Field, string>;
type Make = { id: string; name: string; cars: boolean; motorcycles: boolean };
type Model = { name: string; kind: string | null };
// A change to one field also takes away the errors it decided.
const LINKED = {
  noPlate: ["plate"],
  type: ["make", "model", "plate"],
  plateClass: ["plate"],
  make: ["model"],
} as const;
const VIN = { kind: "vin" } as const;
// The vehicle's form when «Dueño» sits outside it (OwnerSlot's field names it).
const OWNER_FORM = "vehiculo-form";
// How long the form waits once a plate is whole enough before it asks who has it.
const PAUSE = 400;

const CHOICE_LABEL: Record<PlateChoice, string> = {
  particular: "Particular",
  CL: "Carga liviana",
  C: "Carga pesada",
  MOT: "Motocicleta",
  BM: "Bicimoto",
  SJB: "SJB",
  AB: "AB",
  HB: "HB",
  CB: "CB",
  PB: "PB",
  LB: "LB",
  GB: "GB",
  otra: "Otra placa",
};
// A bus's class is its province's letters; the province is said, not shown.
const PROVINCE: Partial<Record<PlateChoice, string>> = {
  SJB: "San José",
  AB: "Alajuela",
  HB: "Heredia",
  CB: "Cartago",
  PB: "Puntarenas",
  LB: "Limón",
  GB: "Guanacaste",
};

// The plate's hint follows «Sin placa», before the scripts too.
const plateOnly = "group-has-[[name=noPlate]:checked]/form:hidden";
const freeOnly = "hidden group-has-[[name=noPlate]:checked]/form:inline";

// The plate as it stands when React takes the page over: typed before the scripts, it counts.
const typedBefore = (live: boolean) => {
  if (live || typeof document === "undefined") return "";
  const el = document.getElementById("plate");
  return el instanceof HTMLInputElement ? el.value.trim() : "";
};

const label = (name: string, optional = false) => (
  <>
    {name}
    {optional && (
      <span className="font-normal text-ink-muted"> (opcional)</span>
    )}
  </>
);

// New and edit vehicle (F2-E, F2-E2, F2-F; docs/f2.md R4 to R6): the type first, then the plate in its class, the type's catalog.
export function VehicleForm({
  shopId,
  customerId,
  vehicleId,
  formToken,
  initial,
  knownPlate = false,
  makes,
  models: firstModels,
  lastYear,
  cancelHref,
  withOwner = false,
}: {
  shopId: string;
  // Reception's search found nothing (F2-F, F2-F3): the plate waits for its type and class, the types its class fits first, and saving starts the reception.
  knownPlate?: boolean;
  // New: the customer it is added to, and the form's one-time token; editing: the vehicle.
  customerId?: string;
  vehicleId?: string;
  formToken?: string;
  initial: VehicleValues;
  makes: Make[];
  // The models of the make the page rendered with, if it is the catalog's.
  models: Model[];
  lastYear: number;
  cancelHref: string;
  // Reception's unknown plate (F2-F2): «Dueño» is chosen in the form, inside an OwnerFlow.
  withOwner?: boolean;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(vehicleId ? updateVehicleAction : createVehicleAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem, clear } = useFieldErrors(
    state,
    LINKED,
  );
  const sent = state?.ok === false ? state.values : undefined;
  const v: VehicleValues = sent
    ? { ...initial, ...sent, noPlate: sent.noPlate ?? "" }
    : initial;
  const [type, setType] = useState(v.type);
  const [plate, setPlate] = useState(v.plate);
  const [noPlate, setNoPlate] = useState(v.noPlate === "on");
  const [make, setMake] = useState(v.make);
  const [model, setModel] = useState(v.model);
  const [vin, setVin] = useState(v.vin);
  const kind = isVehicleType(type) ? type : null;
  const fitting = kind ? makes.filter((m) => makeFits(m, kind)) : [];
  const known = fitting.find((m) => fold(m.name) === fold(make)) ?? null;
  const [loaded, setLoaded] = useState<{
    makeId: string | null;
    list: Model[];
  }>({ makeId: known?.id ?? null, list: firstModels });
  const models =
    known && kind && loaded.makeId === known.id
      ? loaded.list.filter((m) => modelFits(m.kind, kind))
      : [];
  const knownModel = models.some((m) => fold(m.name) === fold(model));
  const live = useHydrated();
  // The plate's class beside it (docs/f2.md, F2-F): chosen, sent back, or read from a stored plate; «otra» leaves it free.
  const [choice, setChoice] = useState<PlateChoice | null>(() => {
    const t = isVehicleType(v.type) ? v.type : null;
    const back = sent?.plateClass;
    if (!t) return null;
    return isPlateChoice(back) ? back : choiceOf(t, v.plate);
  });
  // A plate out of its field until its class is chosen (F2-F3): reception's search (`from` null, taken whole), or one whose new type has several classes.
  const [held, setHeld] = useState<{
    plate: string;
    from: PlateChoice | null;
  } | null>(() =>
    knownPlate && !isVehicleType(v.type) && v.noPlate !== "on"
      ? { plate: typedBefore(live) || v.plate, from: null }
      : null,
  );
  const choices =
    kind && USUAL_CLASSES[kind].length && !noPlate
      ? [...USUAL_CLASSES[kind], "otra" as const]
      : [];
  const prefix = noPlate ? null : prefixOf(choice);
  const waits = !kind
    ? "Primero elija el tipo"
    : !noPlate && !choice && "Primero elija la clase";
  // Free, its class is read from what is typed.
  const free = !noPlate && choice === "otra";
  const plated = free ? plateClass(plate) : null;
  const suggested = held ? plateClass(held.plate) : plated;
  // Kept when it no longer fits its class: said at the field, never cleared (docs/forms.md).
  const misfit =
    !noPlate && !held && choice && plate && !fitsClass(plate, choice)
      ? classMisfit(choice)
      : null;
  const shown = misfit && !errors.plate ? { ...errors, plate: misfit } : errors;
  // A plate moved by its class's change, written once the mask has the new prefix.
  const moved = useRef<string | null>(null);
  useLayoutEffect(() => {
    const to = moved.current;
    const el = document.getElementById("plate");
    moved.current = null;
    if (to === null || !(el instanceof HTMLInputElement)) return;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(el, to);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // Once the scripts arrive the search leaves the field, as the page drew it too: nothing changed yet.
  const first = useRef(held);
  useLayoutEffect(() => {
    const el = document.getElementById("plate");
    if (!first.current || !(el instanceof HTMLInputElement)) return;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(el, "");
    el.defaultValue = "";
  }, []);
  const choose = (next: PlateChoice | null) => {
    if (next === choice && !held) return;
    setChoice(next);
    const at = held ?? { plate, from: choice };
    if (noPlate) {
      if (held) moved.current = held.plate;
      setHeld(null);
      return;
    }
    if (next === null) {
      if (!held) moved.current = "";
      setHeld(at);
      return;
    }
    setHeld(null);
    moved.current = movedPlate(at.plate, at.from, next);
  };
  // «Sin placa» takes a plate waiting as it is; without it, one with no class yet waits again.
  const onNoPlate = (on: boolean, value: string) => {
    setNoPlate(on);
    if (on && held) {
      setHeld(null);
      moved.current = held.plate;
    } else if (!on && kind && !choice) {
      setHeld({ plate: value, from: null });
      moved.current = "";
    }
  };

  // The models of the make typed or chosen, once it is the catalog's.
  const makeId = known?.id ?? null;
  useEffect(() => {
    if (!makeId || loaded.makeId === makeId) return;
    const form = new FormData();
    form.set("shopId", shopId);
    form.set("makeId", makeId);
    let current = true;
    modelsAction(form)
      .then((answer) => {
        if (current && answer.ok) setLoaded({ makeId, list: answer.data });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [makeId, loaded.makeId, shopId]);

  // The vehicle that has the plate typed, as the live check found it; gone when the plate changes.
  const [found, setFound] = useState<Existing | null>(null);
  const asked = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const existing =
    found ??
    (state?.ok === false && state.existing?.field === "plate"
      ? state.existing
      : null);
  const refused = refusalToast(
    state,
    withOwner ? [...FIELDS, "customerId"] : FIELDS,
  );

  const checkPlate = (value: string, free: boolean, left: boolean) => {
    clearTimeout(timer.current);
    const key = plateKey(value, free);
    if (!key || (!left && key.length < 3)) return;
    const ask = `${free}:${key}`;
    if (asked.current === ask) return;
    timer.current = setTimeout(
      async () => {
        asked.current = ask;
        const form = new FormData();
        form.set("shopId", shopId);
        form.set("plate", value);
        if (free) form.set("noPlate", "on");
        if (vehicleId) form.set("vehicleId", vehicleId);
        const answer = await checkPlateAction(form).catch(() => null);
        // Changed meanwhile: this answer is about a plate no longer there.
        if (asked.current !== ask || !answer?.ok || !answer.data) return;
        const hit = answer.data.existing;
        setProblem(
          "plate",
          vehicleFieldErrors(["plate.repetido"], hit).plate ?? null,
        );
        setFound(hit);
      },
      left ? 0 : PAUSE,
    );
  };
  const onPlate = (value: string) => {
    setPlate(value);
    checkPlate(value, noPlate, false);
  };
  // The plate keeps a class the new type has, «Otra placa» stays; a search placed only by the prefix it already has; a make or a model of the other family goes.
  const onType = (next: string) => {
    setType(next);
    if (!isVehicleType(next)) return;
    const at = held ?? { plate, from: choice };
    const fit = fitOf(next, at.plate);
    choose(
      held && held.from === null
        ? fit && prefixOf(fit)
          ? fit
          : firstChoice(next)
        : (fit ?? (at.from === "otra" ? "otra" : firstChoice(next))),
    );
    const listed = makes.find((m) => fold(m.name) === fold(make));
    if (listed && !makeFits(listed, next)) {
      setMake("");
      setModel("");
      return;
    }
    const m = loaded.list.find((x) => fold(x.name) === fold(model));
    if (listed && m && !modelFits(m.kind, next)) setModel("");
  };
  const changed = (e: FormEvent<HTMLFormElement>) => {
    onChange(e);
    const name = (e.target as { name?: string }).name;
    if (name === "plate" || name === "noPlate") {
      asked.current = null;
      setFound(null);
    }
  };

  const field = (name: Field, hint = false) => ({
    "aria-invalid": shown[name] ? true : undefined,
    "aria-describedby":
      [shown[name] && `${name}-error`, hint && `${name}-hint`]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: Field) => {
    const who = name === "plate" && errors.plate ? existing : null;
    return (
      shown[name] && (
        <div className="grid justify-items-start gap-2">
          <FieldError id={`${name}-error`}>{shown[name]}</FieldError>
          {who && (
            <Link
              href={`/app/vehiculos/${who.id}`}
              data-leaves-form
              className={buttonVariants({ variant: "ink", size: "sm" })}
            >
              Ver ese vehículo
              <ArrowRight aria-hidden="true" weight="bold" />
            </Link>
          )}
        </div>
      )
    );
  };
  // Only a consequence: what is not on the list is kept as «Otra» or «Otro».
  const makeHint =
    kind && make.trim() && !known
      ? "No está en la lista: se guarda como «Otra»."
      : null;
  const modelHint =
    !kind || !make.trim() || !model.trim()
      ? null
      : !known
        ? "Con una marca que no está en la lista, el modelo se guarda como «Otro»."
        : knownModel
          ? null
          : "No está en la lista: se guarda como «Otro».";
  const vinCount = vin.replace(/[^0-9A-Za-z]/g, "").length;

  const form = (
    <form
      id={withOwner ? OWNER_FORM : undefined}
      action={submit}
      onInput={changed}
      onPaste={onPaste}
      onChange={changed}
      className="group/form grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="vehiculo" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="vehiculo" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      {customerId && !withOwner && (
        <input type="hidden" name="customerId" value={customerId} />
      )}
      {vehicleId && <input type="hidden" name="vehicleId" value={vehicleId} />}
      {formToken && <input type="hidden" name="formToken" value={formToken} />}
      {knownPlate && <input type="hidden" name="recibir" value="on" />}
      <fieldset disabled={pending} className="grid gap-6">
        <div className="grid gap-1.5 sm:max-w-md">
          <label
            id="type-label"
            htmlFor="type"
            className="text-app-label font-bold"
          >
            Tipo de vehículo
          </label>
          <Select
            // A refusal sends the form back: the select starts again from it.
            key={v.type}
            id="type"
            name="type"
            labelId="type-label"
            placeholder="Elija el tipo"
            options={TYPE_OPTIONS}
            shown={[COMMON_TYPES]}
            more="Más tipos"
            first={
              knownPlate && suggested?.suggests.length
                ? { label: "Según la placa", values: suggested.suggests }
                : undefined
            }
            search={false}
            value={type}
            onValue={onType}
            required
            invalid={!!errors.type}
            describedBy={errors.type ? "type-error" : undefined}
          />
          {err("type")}
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="plate" className="text-app-label font-bold">
            <span className={plateOnly}>Placa</span>
            <span className={freeOnly}>Identificación del vehículo</span>
          </label>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <MaskedInput
              id="plate"
              name="plate"
              format={{ kind: "plate", noPlate, prefix }}
              autoComplete="off"
              spellCheck={false}
              defaultValue={live && held ? "" : v.plate}
              disabled={live && !!waits}
              placeholder={
                live && waits
                  ? waits
                  : noPlate || prefix
                    ? undefined
                    : "Ej.: ABC-123"
              }
              required
              className="plate-text text-app-heading uppercase placeholder:font-normal placeholder:normal-case sm:max-w-xs"
              onChange={(e) => onPlate(e.currentTarget.value)}
              onBlur={(e) => checkPlate(e.currentTarget.value, noPlate, true)}
              onProblem={(p) => setProblem("plate", p)}
              {...field("plate", noPlate)}
            />
            {/* Needs the scripts; without them the plate is one plain field, and no class is sent. */}
            {choices.length > 0 && (
              <fieldset hidden={!live} disabled={!live}>
                <legend className="sr-only">Clase de placa</legend>
                <div className="flex flex-wrap gap-2">
                  {choices.map((c) => (
                    <label
                      key={c}
                      className="flex min-h-tap cursor-pointer items-center justify-center rounded-control border-2 border-border-strong bg-surface-raised px-4 font-bold transition-colors duration-(--duration-fast) ease-standard has-checked:bg-surface-inverse has-checked:text-ink-inverse has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
                    >
                      <input
                        type="radio"
                        name="plateClass"
                        value={c}
                        checked={choice === c}
                        onChange={() => choose(c)}
                        aria-label={
                          PROVINCE[c] && `${CHOICE_LABEL[c]}, ${PROVINCE[c]}`
                        }
                        className="sr-only"
                      />
                      {CHOICE_LABEL[c]}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {/* Read from the plate, never asked: said as it changes. */}
            <p
              id="plate-class"
              aria-live="polite"
              className={free ? "min-h-7.5" : undefined}
            >
              {plated && (
                <>
                  <span className="sr-only">Clase: </span>
                  <Badge tone="plain" tail={false}>
                    {plated.label}
                  </Badge>
                </>
              )}
            </p>
          </div>
          <p
            id="plate-hint"
            className={`text-app-label text-ink-muted ${freeOnly}`}
          >
            De 1 a {LIMITS.freePlate} letras y números: un permiso temporal, una
            placa extranjera o el VIN.
          </p>
          {err("plate")}
          <label className="flex min-h-tap cursor-pointer items-center gap-3 self-start">
            <input
              type="checkbox"
              name="noPlate"
              defaultChecked={v.noPlate === "on"}
              onChange={(e) => {
                const free = e.currentTarget.checked;
                const p = e.currentTarget.form?.elements.namedItem("plate");
                const value = p instanceof HTMLInputElement ? p.value : "";
                onNoPlate(free, value);
                if (value) checkPlate(value, free, true);
              }}
              className="size-6 shrink-0 cursor-pointer accent-ink"
            />
            <span className="font-semibold">Sin placa / extranjera</span>
          </label>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label
              id="make-label"
              htmlFor="make"
              className="text-app-label font-bold"
            >
              {label("Marca", true)}
            </label>
            <Select
              id="make"
              name="make"
              labelId="make-label"
              placeholder="Ej.: Toyota"
              waits={!kind && "Primero elija el tipo"}
              options={fitting.map((m) => m.name)}
              fallback={makes.map((m) => m.name)}
              free={(typed) =>
                fitting.some((m) => fold(m.name) === fold(typed))
                  ? null
                  : `Otra marca: «${typed}»`
              }
              value={make}
              onValue={(value, picked) => {
                // Another make, picked or typed whole: the model was the other one's.
                const next = fitting.find((m) => fold(m.name) === fold(value));
                const other = picked
                  ? fold(value) !== fold(make)
                  : !!next && next.id !== known?.id;
                if (!value.trim() || other) setModel("");
                setMake(value);
              }}
              onBlur={() => {
                if (known && known.name !== make) setMake(known.name);
              }}
              clearable
              maxLength={LIMITS.makeOrModel}
              invalid={!!errors.make}
              describedBy={
                [errors.make && "make-error", makeHint && "make-hint"]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            {makeHint && (
              <p id="make-hint" className="text-app-label text-ink-muted">
                {makeHint}
              </p>
            )}
            {err("make")}
          </div>
          <div className="grid content-start gap-1.5">
            <label
              id="model-label"
              htmlFor="model"
              className="text-app-label font-bold"
            >
              {label("Modelo", true)}
            </label>
            <Select
              id="model"
              name="model"
              labelId="model-label"
              placeholder="Ej.: Hilux"
              waits={
                (!kind && "Primero elija el tipo") ||
                (!make.trim() && "Primero elija la marca")
              }
              options={models.map((m) => m.name)}
              fallback={firstModels.map((m) => m.name)}
              free={(typed) =>
                !make.trim() || knownModelOf(models, typed)
                  ? null
                  : `Otro modelo: «${typed}»`
              }
              value={model}
              onValue={(value) => setModel(value)}
              onBlur={() => {
                const listed = models.find((m) => fold(m.name) === fold(model));
                if (listed && listed.name !== model) setModel(listed.name);
              }}
              clearable
              maxLength={LIMITS.makeOrModel}
              invalid={!!errors.model}
              describedBy={
                [errors.model && "model-error", modelHint && "model-hint"]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            {modelHint && (
              <p id="model-hint" className="text-app-label text-ink-muted">
                {modelHint}
              </p>
            )}
            {err("model")}
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label htmlFor="year" className="text-app-label font-bold">
              {label("Año", true)}
            </label>
            <YearPicker
              id="year"
              name="year"
              first={LIMITS.firstYear}
              last={lastYear}
              defaultValue={v.year}
              placeholder="Ej.: 2018"
              {...field("year")}
            />
            {err("year")}
          </div>
          <div className="grid content-start gap-1.5">
            <label
              id="color-label"
              htmlFor="color"
              className="text-app-label font-bold"
            >
              {label("Color", true)}
            </label>
            <Select
              key={v.color}
              id="color"
              name="color"
              labelId="color-label"
              placeholder="Elija el color"
              options={COLOR_OPTIONS}
              defaultValue={v.color}
              search={false}
              clearable
              invalid={!!errors.color}
              describedBy={errors.color ? "color-error" : undefined}
            />
            {err("color")}
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label
              id="fuel-label"
              htmlFor="fuel"
              className="text-app-label font-bold"
            >
              {label("Combustible", true)}
            </label>
            <Select
              key={v.fuel}
              id="fuel"
              name="fuel"
              labelId="fuel-label"
              placeholder="Elija el combustible"
              options={FUEL_OPTIONS}
              defaultValue={v.fuel}
              clearable
              invalid={!!errors.fuel}
              describedBy={errors.fuel ? "fuel-error" : undefined}
            />
            {err("fuel")}
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor="engine" className="text-app-label font-bold">
              {label("Motor", true)}
            </label>
            <Input
              id="engine"
              name="engine"
              autoComplete="off"
              defaultValue={v.engine}
              placeholder="Ej.: 1.5 L o 150 cc"
              maxLength={LIMITS.engine}
              {...field("engine")}
            />
            {err("engine")}
          </div>
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="vin" className="text-app-label font-bold">
            {label("VIN", true)}
          </label>
          <MaskedInput
            id="vin"
            name="vin"
            format={VIN}
            autoComplete="off"
            spellCheck={false}
            defaultValue={v.vin}
            placeholder="Ej.: 1HGCM82633A004352"
            className="plate-text uppercase placeholder:font-normal placeholder:normal-case sm:max-w-md"
            onChange={(e) => setVin(e.currentTarget.value)}
            onProblem={(p) => setProblem("vin", p)}
            {...field("vin", true)}
          />
          <p
            id="vin-hint"
            className="flex justify-between gap-4 text-app-label text-ink-muted sm:max-w-md"
          >
            <span>{LIMITS.vin} letras y números, sin I, O ni Q</span>
            {vinCount > 0 && (
              <span className="numeric" aria-hidden="true">
                {vinCount} de {LIMITS.vin}
              </span>
            )}
          </p>
          {err("vin")}
        </div>
      </fieldset>

      <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="w-full sm:w-auto"
        >
          {pending
            ? "Guardando…"
            : vehicleId
              ? "Guardar cambios"
              : knownPlate
                ? "Guardar y seguir"
                : "Guardar vehículo"}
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
  return withOwner ? (
    <div className="grid gap-8">
      <OwnerSlot
        form={OWNER_FORM}
        field="customerId"
        problem={errors.customerId}
        onChosen={() => clear("customerId")}
      />
      <section aria-labelledby="vehiculo-titulo" className="grid gap-3">
        <h2
          id="vehiculo-titulo"
          className="font-display text-app-heading font-extrabold"
        >
          Vehículo
        </h2>
        {form}
      </section>
    </div>
  ) : (
    form
  );
}

const knownModelOf = (models: Model[], typed: string) =>
  models.some((m) => fold(m.name) === fold(typed));
