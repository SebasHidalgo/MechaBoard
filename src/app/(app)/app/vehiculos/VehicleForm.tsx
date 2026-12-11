"use client";

import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Chevron } from "@/components/ui/chevron";
import { Combobox } from "@/components/ui/combobox";
import { legendClass, selectClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import {
  COLOR_LABEL,
  FUEL_LABEL,
  VEHICLE_KIND_LABEL,
} from "@/lib/customer-display";
import {
  LIMITS,
  VEHICLE_COLORS,
  VEHICLE_FUELS,
  VEHICLE_KINDS,
} from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { cn } from "@/lib/utils";
import { fold, vehicleFieldErrors } from "@/lib/vehicle-form";
import type { Existing } from "@/shared/result";
import {
  checkPlateAction,
  createVehicleAction,
  modelsAction,
  updateVehicleAction,
} from "./actions";

const FIELDS = [
  "plate",
  "noPlate",
  "kind",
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
const LINKED = { noPlate: ["plate"], make: ["model"] } as const;
const VIN = { kind: "vin" } as const;
// How long the form waits once a plate is whole enough before it asks who has it.
const PAUSE = 400;

// The plate's hint follows «Sin placa», before the scripts too.
const plateOnly = "group-has-[[name=noPlate]:checked]/form:hidden";
const freeOnly = "hidden group-has-[[name=noPlate]:checked]/form:inline";

// Motorcycles list the makes and models that cover them; every other type, the cars' (docs/f2.md, R6).
const forKind = (kind: string) =>
  kind === "motorcycle" ? "motorcycle" : "car";
const makesFor = (makes: Make[], kind: string) =>
  makes
    .filter((m) => (forKind(kind) === "motorcycle" ? m.motorcycles : m.cars))
    .map((m) => m.name);
const modelsFor = (models: Model[], kind: string) =>
  models
    .filter(
      (m) =>
        !m.kind ||
        (m.kind === "motorcycle") === (forKind(kind) === "motorcycle"),
    )
    .map((m) => m.name);

// New and edit vehicle (F2-E; docs/f2.md R4 to R6): the plate first, make and model from the catalog or free.
export function VehicleForm({
  shopId,
  customerId,
  vehicleId,
  formToken,
  initial,
  makes,
  models: firstModels,
  lastYear,
  cancelHref,
}: {
  shopId: string;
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
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(vehicleId ? updateVehicleAction : createVehicleAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    LINKED,
  );
  const sent = state?.ok === false ? state.values : undefined;
  const v: VehicleValues = sent
    ? { ...initial, ...sent, noPlate: sent.noPlate ?? "" }
    : initial;
  const [kind, setKind] = useState(v.kind || "car");
  const [noPlate, setNoPlate] = useState(v.noPlate === "on");
  const [make, setMake] = useState(v.make);
  const [model, setModel] = useState(v.model);
  const known = makes.find((m) => fold(m.name) === fold(make)) ?? null;
  const [loaded, setLoaded] = useState<{
    makeId: string | null;
    list: Model[];
  }>({ makeId: known?.id ?? null, list: firstModels });
  const models = known && loaded.makeId === known.id ? loaded.list : [];
  const knownModel = models.some((m) => fold(m.name) === fold(model));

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
  const refused = refusalToast(state, FIELDS);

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
  const changed = (e: FormEvent<HTMLFormElement>) => {
    onChange(e);
    const name = (e.target as { name?: string }).name;
    if (name === "plate" || name === "noPlate") {
      asked.current = null;
      setFound(null);
    }
  };

  const field = (name: Field, hint = false) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && `${name}-error`, hint && `${name}-hint`]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: Field) => {
    const who = name === "plate" && errors.plate ? existing : null;
    return (
      errors[name] && (
        <div className="grid justify-items-start gap-2">
          <FieldError id={`${name}-error`}>{errors[name]}</FieldError>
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
  const makeHint = !make.trim()
    ? "Escriba para buscarla. Si no está en la lista, se guarda como «Otra»."
    : known
      ? "Está en la lista."
      : "No está en la lista: se guarda como «Otra».";
  const modelHint = !make.trim()
    ? "Primero la marca."
    : !known
      ? "Con una marca que no está en la lista, el modelo se guarda como «Otro»."
      : !model.trim()
        ? "Escriba para buscarlo. Si no está en la lista, se guarda como «Otro»."
        : knownModel
          ? "Está en la lista."
          : "No está en la lista: se guarda como «Otro».";

  return (
    <form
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
      {customerId && (
        <input type="hidden" name="customerId" value={customerId} />
      )}
      {vehicleId && <input type="hidden" name="vehicleId" value={vehicleId} />}
      {formToken && <input type="hidden" name="formToken" value={formToken} />}
      <fieldset disabled={pending} className="grid gap-6">
        <div className="grid gap-1.5">
          <label htmlFor="plate" className="text-app-label font-bold">
            <span className={plateOnly}>Placa</span>
            <span className={freeOnly}>Identificación del vehículo</span>
          </label>
          <MaskedInput
            id="plate"
            name="plate"
            format={{ kind: "plate", noPlate }}
            autoComplete="off"
            spellCheck={false}
            defaultValue={v.plate}
            required
            className="plate-text text-app-heading uppercase sm:max-w-xs"
            onChange={(e) => checkPlate(e.currentTarget.value, noPlate, false)}
            onBlur={(e) => checkPlate(e.currentTarget.value, noPlate, true)}
            onProblem={(p) => setProblem("plate", p)}
            {...field("plate", true)}
          />
          <p id="plate-hint" className="text-app-label text-ink-muted">
            <span className={plateOnly}>
              Como está en la placa: BÑR-482 o CÑ-123456.
            </span>
            <span className={freeOnly}>
              De 1 a {LIMITS.freePlate} letras y números: un permiso temporal,
              una placa extranjera o el VIN.
            </span>
          </p>
          {err("plate")}
          <label className="flex min-h-tap cursor-pointer items-center gap-3 self-start">
            <input
              type="checkbox"
              name="noPlate"
              defaultChecked={v.noPlate === "on"}
              onChange={(e) => {
                const free = e.currentTarget.checked;
                setNoPlate(free);
                const plate = e.currentTarget.form?.elements.namedItem("plate");
                if (plate instanceof HTMLInputElement)
                  checkPlate(plate.value, free, true);
              }}
              className="size-6 shrink-0 cursor-pointer accent-ink"
            />
            <span className="font-semibold">Sin placa / extranjera</span>
          </label>
        </div>

        <fieldset className="grid" {...field("kind")}>
          <legend className={legendClass}>Tipo de vehículo</legend>
          {/* Two by two and the last whole on phones; three and two from 640 px: even rows, each name on one line. */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            {VEHICLE_KINDS.map((k, i) => (
              <label
                key={k}
                className={cn(
                  i < 3 ? "sm:col-span-2" : "sm:col-span-3",
                  i === VEHICLE_KINDS.length - 1 && "col-span-2",
                  "flex min-h-tap cursor-pointer items-center justify-center rounded-control border-2 border-border-strong bg-surface-raised px-3 py-2 text-center font-bold transition-colors duration-(--duration-fast) ease-standard has-checked:bg-surface-inverse has-checked:text-ink-inverse has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
                )}
              >
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  defaultChecked={(v.kind || "car") === k}
                  onChange={() => setKind(k)}
                  className="sr-only"
                />
                {VEHICLE_KIND_LABEL[k]}
              </label>
            ))}
          </div>
          {err("kind")}
        </fieldset>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label
              id="make-label"
              htmlFor="make"
              className="text-app-label font-bold"
            >
              Marca{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <Combobox
              id="make"
              name="make"
              labelId="make-label"
              options={makesFor(makes, kind)}
              other={(typed) =>
                makes.some((m) => fold(m.name) === fold(typed))
                  ? null
                  : `Otra marca: «${typed}»`
              }
              value={make}
              onValue={(value, picked) => {
                if (picked && fold(value) !== fold(make)) setModel("");
                setMake(value);
              }}
              onBlur={() => {
                if (known && known.name !== make) setMake(known.name);
              }}
              maxLength={LIMITS.makeOrModel}
              {...field("make", true)}
            />
            <p id="make-hint" className="text-app-label text-ink-muted">
              {makeHint}
            </p>
            {err("make")}
          </div>
          <div className="grid content-start gap-1.5">
            <label
              id="model-label"
              htmlFor="model"
              className="text-app-label font-bold"
            >
              Modelo{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <Combobox
              id="model"
              name="model"
              labelId="model-label"
              options={modelsFor(models, kind)}
              other={(typed) =>
                !make.trim() || models.some((m) => fold(m.name) === fold(typed))
                  ? null
                  : `Otro modelo: «${typed}»`
              }
              value={model}
              onValue={(value) => setModel(value)}
              onBlur={() => {
                const listed = models.find((m) => fold(m.name) === fold(model));
                if (listed && listed.name !== model) setModel(listed.name);
              }}
              maxLength={LIMITS.makeOrModel}
              {...field("model", true)}
            />
            <p id="model-hint" className="text-app-label text-ink-muted">
              {modelHint}
            </p>
            {err("model")}
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label htmlFor="year" className="text-app-label font-bold">
              Año <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <Input
              id="year"
              name="year"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={v.year}
              maxLength={4}
              className="numeric"
              {...field("year", true)}
            />
            <p id="year-hint" className="text-app-label text-ink-muted">
              De {LIMITS.firstYear} a {lastYear}
            </p>
            {err("year")}
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor="color" className="text-app-label font-bold">
              Color{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <span className="relative block">
              <select
                key={v.color}
                id="color"
                name="color"
                defaultValue={v.color}
                className={selectClass}
                {...field("color")}
              >
                <option value="">Sin indicar</option>
                {VEHICLE_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {COLOR_LABEL[c]}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
            {err("color")}
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label htmlFor="fuel" className="text-app-label font-bold">
              Combustible{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <span className="relative block">
              <select
                key={v.fuel}
                id="fuel"
                name="fuel"
                defaultValue={v.fuel}
                className={selectClass}
                {...field("fuel")}
              >
                <option value="">Sin indicar</option>
                {VEHICLE_FUELS.map((f) => (
                  <option key={f} value={f}>
                    {FUEL_LABEL[f]}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
            {err("fuel")}
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor="engine" className="text-app-label font-bold">
              Motor{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </label>
            <Input
              id="engine"
              name="engine"
              autoComplete="off"
              defaultValue={v.engine}
              maxLength={LIMITS.engine}
              {...field("engine", true)}
            />
            <p id="engine-hint" className="text-app-label text-ink-muted">
              Por ejemplo 1.5 L o 150 cc
            </p>
            {err("engine")}
          </div>
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="vin" className="text-app-label font-bold">
            VIN <span className="font-normal text-ink-muted">(opcional)</span>
          </label>
          <MaskedInput
            id="vin"
            name="vin"
            format={VIN}
            autoComplete="off"
            spellCheck={false}
            defaultValue={v.vin}
            className="plate-text uppercase sm:max-w-md"
            onProblem={(p) => setProblem("vin", p)}
            {...field("vin", true)}
          />
          <p id="vin-hint" className="text-app-label text-ink-muted">
            {LIMITS.vin} letras y números, sin I, O ni Q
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
}
