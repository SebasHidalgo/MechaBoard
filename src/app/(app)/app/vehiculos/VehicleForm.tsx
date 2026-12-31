"use client";

import { ArrowLeft, ArrowRight, Warning } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useKept } from "@/components/kept-form";
import { useSavedElsewhere, type Saved } from "@/components/saved-elsewhere";
import { Button, buttonVariants, overLabel } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Select } from "@/components/ui/select";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { YearPicker } from "@/components/ui/year-picker";
import { DefaultSubmit } from "@/components/ui/default-submit";
import { refusalToast, RELOAD } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import { vehicleParts, type VehicleFormValues } from "@/lib/form-parts";
import { VEHICLE_TYPE_LABEL } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import {
  LISTED_MAKE,
  LISTED_TYPE,
  OTHER_CHOICE,
  otherField,
  PLATE_HINT,
  fold,
  plateExample,
  vehicleFieldErrors,
  type FormCatalog,
} from "@/lib/vehicle-form";
import {
  COLOR_OPTIONS,
  COMMON_TYPES,
  FUEL_OPTIONS,
  TYPE_OPTIONS,
} from "@/lib/vehicle-options";
import type { Existing } from "@/shared/result";
import { Region, RegionTitle } from "@/components/ui/region";
import { ActionBar } from "../recibir/ActionBar";
import { OwnerSlot } from "./OwnerSlot";
import {
  checkPlateAction,
  createVehicleAction,
  updateVehicleAction,
} from "./actions";
import { useCatalog } from "./useCatalog";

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
const NO_PARTS: typeof vehicleParts = [];
// A change to one field also takes away the errors it decided.
const LINKED = {
  noPlate: ["plate"],
  type: ["make", "model"],
  make: ["model"],
} as const;
const VIN = { kind: "vin" } as const;
// How long the form waits once a plate is whole enough before it asks who has it.
const PAUSE = 400;

// What is on no list is kept as typed, and Administración reviews it (docs/f2.md, "Vehicles saved with «Otra» or «Otro»").
const REVIEWED = {
  make: "La revisamos para sumarla a la lista.",
  model: "Lo revisamos para sumarlo a la lista.",
};
// Before the scripts no one can say whether it is on the list: said once «Otra» has something written, by CSS.
const UNSURE = {
  make: `Si no está en la lista, se guarda como «Otra». ${REVIEWED.make}`,
  model: `Si no está en la lista, se guarda como «Otro». ${REVIEWED.model}`,
};
const onceWritten =
  "hidden group-has-[[data-other]:checked]/pick:group-has-[input:not(:placeholder-shown)]/pick:block";

// The plate's hint follows «Sin placa», before the scripts too.
const plateOnly = "group-has-[[name=noPlate]:checked]/form:hidden";
const freeOnly = "hidden group-has-[[name=noPlate]:checked]/form:inline";

const label = (name: string, optional = false) => (
  <>
    {name}
    {optional && (
      <span className="font-normal text-ink-muted"> (opcional)</span>
    )}
  </>
);

// New and edit vehicle (F2-E, F2-E2, F2-F4; docs/f2.md R4 to R6): the plate written whole, the type apart, the type's catalog.
export function VehicleForm({
  shopId,
  customerId,
  vehicleId,
  formToken,
  initial,
  saved,
  receive = false,
  catalog: lists,
  lastYear,
  cancelHref,
  withOwner = false,
}: {
  shopId: string;
  // Reception's search found nothing (F2-F): the plate comes as searched, and saving starts the reception.
  receive?: boolean;
  // New: the customer it is added to, and the form's one-time token; editing: the vehicle.
  customerId?: string;
  vehicleId?: string;
  formToken?: string;
  initial: VehicleValues;
  // Editing: who saved it last, at which revision, and who this is.
  saved?: Omit<Saved<VehicleFormValues>, "values"> & { me: string };
  // The type's makes and the make's models the page rendered with; editing, what was saved (F2-G3).
  catalog: FormCatalog;
  lastYear: number;
  cancelHref: string;
  // Reception's unknown plate (F2-F2): «Dueño» is chosen in the form, inside an OwnerFlow.
  withOwner?: boolean;
}) {
  // Its first send's token stays (a live fetch brings another, and a second tap is the same send) until the page is left: KeptForm draws the form again.
  const [sentToken, setSentToken] = useState<string>();
  const token = sentToken ?? formToken;
  const kept = useKept();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  // The form's own id: «Dueño» sits outside it, and OwnerSlot's field names it.
  const formId = id("form");
  const [state, submit, pending] = useActionState(
    staleSafe(vehicleId ? updateVehicleAction : createVehicleAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem, clear } = useFieldErrors(
    state,
    LINKED,
  );
  const form = useRef<HTMLFormElement>(null);
  const elsewhere = useSavedElsewhere({
    form,
    parts: vehicleId ? vehicleParts : NO_PARTS,
    what: "este vehículo",
    now: {
      values: { ...initial, makeOther: "", modelOther: "" },
      revision: saved?.revision,
      by: saved?.by ?? null,
    },
    me: saved?.me ?? "",
    page: `/app/vehiculos/${vehicleId}/editar`,
    state,
    pending,
    toastId: "vehiculo",
  });
  // The lists go with the vehicle as drawn: a live fetch brings others.
  const [catalog] = useState(lists);
  const v = asSent<VehicleValues>(elsewhere.drawn, elsewhere.sent, FIELDS);
  const [type, setType] = useState(v.type);
  const [noPlate, setNoPlate] = useState(v.noPlate === "on");
  const [make, setMake] = useState(v.make);
  const [model, setModel] = useState(v.model);
  const [vin, setVin] = useState(v.vin);
  const cat = useCatalog({
    shopId,
    catalog,
    type,
    make,
    model,
    setMake,
    setModel,
  });
  const { kind, known, makes, models, knownModel } = cat;
  // Each in its list's spelling, whenever the list arrives; only the one being typed stays as typed (DANOS3).
  const [typing, setTyping] = useState<"make" | "model" | null>(null);
  const shownMake = typing !== "make" && known ? known.name : make;
  const listedModel = models.find((m) => fold(m.name) === fold(model));
  const shownModel =
    typing !== "model" && listedModel ? listedModel.name : model;
  const live = useHydrated();
  // Before the scripts, the lists come with the page: a button sends the form back for the type's makes or the make's models (F2-H).
  const reload = (what: "marcas" | "modelos", text: string) =>
    !live && (
      <Button
        type="submit"
        name={RELOAD}
        value={what}
        variant="outline"
        size="sm"
        formNoValidate
        className={overLabel}
      >
        {text}
      </Button>
    );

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
  const refused = elsewhere.said
    ? null
    : refusalToast(state, withOwner ? [...FIELDS, "customerId"] : FIELDS);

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
  const onPlate = (value: string) => checkPlate(value, noPlate, false);
  // The plate never follows the type (F2-F4); a make or a model the new type lacks goes, said in a toast.
  const onType = (next: string) => {
    cat.onType(next);
    setType(next);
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
      [errors[name] && id(`${name}-error`), hint && id(`${name}-hint`)]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: Field) => {
    const who = name === "plate" && errors.plate ? existing : null;
    return (
      errors[name] && (
        <div className="grid justify-items-start gap-2">
          <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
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
  // Only a consequence, once the type's lists are in: what is not on them is kept as «Otra» or «Otro», and reviewed.
  const makeHint =
    cat.makesReady && make.trim() && !known
      ? `No está en la lista: se guarda como «Otra». ${REVIEWED.make}`
      : null;
  const modelHint =
    !cat.makesReady || !make.trim() || !model.trim()
      ? null
      : !known
        ? `Con una marca que no está en la lista, el modelo se guarda como «Otro». ${REVIEWED.model}`
        : !cat.modelsReady || knownModel
          ? null
          : `No está en la lista: se guarda como «Otro». ${REVIEWED.model}`;
  const hint = (field: "make" | "model") => {
    const known = field === "make" ? makeHint : modelHint;
    return (
      (known || !live) && (
        <p
          id={id(`${field}-hint`)}
          className={cn("text-app-label text-ink-muted", !known && onceWritten)}
        >
          {known || UNSURE[field]}
        </p>
      )
    );
  };
  // A saved make or model the catalog no longer gives this type: kept as it is, marked (F2-G3).
  const typeLabel = kind ? VEHICLE_TYPE_LABEL[kind] : "";
  const misfit = (field: "make" | "model") => {
    const shown =
      field === "make"
        ? cat.misfitMake &&
          `${shownMake} no tiene vehículos tipo «${typeLabel}» en el catálogo. Se guarda así; puede elegir otra marca o cambiar el tipo.`
        : cat.misfitModel &&
          `El ${model} no es tipo «${typeLabel}» en el catálogo. Se guarda así; puede elegir otro modelo o cambiar el tipo.`;
    return (
      shown && (
        <p
          id={id(`${field}-misfit`)}
          className="flex items-start gap-2 text-app-label text-ink"
        >
          <Warning
            aria-hidden="true"
            weight="fill"
            className="mt-0.5 size-4 shrink-0 text-warning"
          />
          <span>{shown}</span>
        </p>
      )
    );
  };
  const vinCount = vin.replace(/[^0-9A-Za-z]/g, "").length;

  const drawnForm = (
    <form
      ref={form}
      id={withOwner ? formId : undefined}
      action={submit}
      onSubmit={() => setSentToken(token)}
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
      {token && <input type="hidden" name="formToken" value={token} />}
      {receive && <input type="hidden" name="recibir" value="on" />}
      {elsewhere.hidden}
      {elsewhere.comparison}
      {!live && (
        <>
          <DefaultSubmit />
          <input type="hidden" name={LISTED_TYPE} value={v.type} />
          <input type="hidden" name={LISTED_MAKE} value={v.make} />
        </>
      )}
      <fieldset disabled={pending} className="grid gap-6">
        <div className="grid gap-1.5">
          <label htmlFor={id("plate")} className="text-app-label font-bold">
            <span className={plateOnly}>Placa</span>
            <span className={freeOnly}>Identificación del vehículo</span>
          </label>
          <MaskedInput
            id={id("plate")}
            name="plate"
            format={{ kind: "plate", noPlate }}
            autoComplete="off"
            spellCheck={false}
            defaultValue={v.plate}
            placeholder={noPlate ? undefined : plateExample(kind)}
            required
            className="plate-text text-app-heading uppercase placeholder:font-normal placeholder:normal-case sm:max-w-xs"
            onChange={(e) => onPlate(e.currentTarget.value)}
            onBlur={(e) => checkPlate(e.currentTarget.value, noPlate, true)}
            onProblem={(p) => setProblem("plate", p)}
            {...field("plate", true)}
          />
          {/* One hint, switched with «Sin placa» by CSS, before the scripts too. */}
          <p id={id("plate-hint")} className="text-app-label text-ink-muted">
            <span className={plateOnly}>{PLATE_HINT}</span>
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
                const p = e.currentTarget.form?.elements.namedItem("plate");
                const value = p instanceof HTMLInputElement ? p.value : "";
                setNoPlate(free);
                if (value) checkPlate(value, free, true);
              }}
              className="size-6 shrink-0 cursor-pointer accent-ink"
            />
            <span className="font-semibold">Sin placa / extranjera</span>
          </label>
        </div>

        <div className="grid gap-1.5 sm:max-w-md">
          <label
            id={id("type-label")}
            htmlFor={id("type")}
            className="text-app-label font-bold"
          >
            Tipo de vehículo
          </label>
          <div className="relative">
            <Select
              // A refusal sends the form back: the select starts again from it.
              key={v.type}
              id={id("type")}
              name="type"
              labelId={id("type-label")}
              placeholder="Elija el tipo"
              options={TYPE_OPTIONS}
              shown={[COMMON_TYPES]}
              more="Más tipos"
              search={false}
              value={type}
              onValue={onType}
              required
              invalid={!!errors.type}
              describedBy={errors.type ? id("type-error") : undefined}
            />
            {reload("marcas", "Ver marcas")}
          </div>
          {err("type")}
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="group/pick grid content-start gap-1.5">
            <label
              id={id("make-label")}
              htmlFor={id("make")}
              className="text-app-label font-bold"
            >
              {label("Marca", true)}
            </label>
            <div className="relative">
              <Select
                id={id("make")}
                name="make"
                labelId={id("make-label")}
                placeholder="Ej.: Toyota"
                waits={!kind && "Primero elija el tipo"}
                options={makes.map((m) => m.name)}
                lead={{
                  count: cat.lead,
                  label: "Las más usadas en su taller",
                  rest: "Todas, por nombre",
                }}
                fallback={[
                  ...makes.map((m) => m.name),
                  ...(cat.misfitMake ? [make] : []),
                ]}
                native={{
                  empty: kind
                    ? "Elija la marca"
                    : "Elija el tipo y toque «Ver marcas»",
                  value: OTHER_CHOICE.make,
                  label: "Otra marca",
                  name: otherField("make"),
                  field: "Nombre de la marca",
                  hint: makeHint ? undefined : id("make-hint"),
                }}
                free={(typed) =>
                  makes.some((m) => fold(m.name) === fold(typed)) ||
                  (cat.misfitMake && fold(typed) === fold(make))
                    ? null
                    : `Otra marca: «${typed}»`
                }
                value={shownMake}
                onValue={(value, picked) => {
                  setTyping(picked ? null : "make");
                  // Another make, picked or typed whole: the model was the other one's.
                  const next = makes.find((m) => fold(m.name) === fold(value));
                  const other = picked
                    ? fold(value) !== fold(make)
                    : !!next && next.id !== known?.id;
                  if (!value.trim() || other) setModel("");
                  setMake(value);
                }}
                onBlur={() => setTyping(null)}
                clearable
                maxLength={LIMITS.makeOrModel}
                invalid={!!errors.make}
                describedBy={
                  [
                    errors.make && id("make-error"),
                    makeHint && id("make-hint"),
                    cat.misfitMake && id("make-misfit"),
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
              />
              {reload("modelos", "Ver modelos")}
            </div>
            {hint("make")}
            {misfit("make")}
            {err("make")}
          </div>
          <div className="group/pick grid content-start gap-1.5">
            <label
              id={id("model-label")}
              htmlFor={id("model")}
              className="text-app-label font-bold"
            >
              {label("Modelo", true)}
            </label>
            <Select
              id={id("model")}
              name="model"
              labelId={id("model-label")}
              placeholder="Ej.: Hilux"
              waits={
                (!kind && "Primero elija el tipo") ||
                (!make.trim() && "Primero elija la marca")
              }
              options={models.map((m) => m.name)}
              fallback={[
                ...models.map((m) => m.name),
                ...(cat.misfitModel ? [model] : []),
              ]}
              native={{
                empty: cat.modelsReady
                  ? "Elija el modelo"
                  : !kind
                    ? "Elija el tipo y toque «Ver marcas»"
                    : !make.trim()
                      ? "Elija la marca y toque «Ver modelos»"
                      : known
                        ? "Toque «Ver modelos»"
                        : "Elija «Otro modelo»",
                value: OTHER_CHOICE.model,
                label: "Otro modelo",
                name: otherField("model"),
                field: "Nombre del modelo",
                hint: modelHint ? undefined : id("model-hint"),
              }}
              free={(typed) =>
                !make.trim() ||
                models.some((m) => fold(m.name) === fold(typed)) ||
                (cat.misfitModel && fold(typed) === fold(model))
                  ? null
                  : `Otro modelo: «${typed}»`
              }
              value={shownModel}
              onValue={(value, picked) => {
                setTyping(picked ? null : "model");
                setModel(value);
              }}
              onBlur={() => setTyping(null)}
              clearable
              maxLength={LIMITS.makeOrModel}
              invalid={!!errors.model}
              describedBy={
                [
                  errors.model && id("model-error"),
                  modelHint && id("model-hint"),
                  cat.misfitModel && id("model-misfit"),
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            {hint("model")}
            {misfit("model")}
            {err("model")}
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label htmlFor={id("year")} className="text-app-label font-bold">
              {label("Año", true)}
            </label>
            <YearPicker
              id={id("year")}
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
              id={id("color-label")}
              htmlFor={id("color")}
              className="text-app-label font-bold"
            >
              {label("Color", true)}
            </label>
            <Select
              key={v.color}
              id={id("color")}
              name="color"
              labelId={id("color-label")}
              placeholder="Elija el color"
              options={COLOR_OPTIONS}
              defaultValue={v.color}
              search={false}
              clearable
              invalid={!!errors.color}
              describedBy={errors.color ? id("color-error") : undefined}
            />
            {err("color")}
          </div>
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <label
              id={id("fuel-label")}
              htmlFor={id("fuel")}
              className="text-app-label font-bold"
            >
              {label("Combustible", true)}
            </label>
            <Select
              key={v.fuel}
              id={id("fuel")}
              name="fuel"
              labelId={id("fuel-label")}
              placeholder="Elija el combustible"
              options={FUEL_OPTIONS}
              defaultValue={v.fuel}
              clearable
              invalid={!!errors.fuel}
              describedBy={errors.fuel ? id("fuel-error") : undefined}
            />
            {err("fuel")}
          </div>
          <div className="grid content-start gap-1.5">
            <label htmlFor={id("engine")} className="text-app-label font-bold">
              {label("Motor", true)}
            </label>
            <Input
              id={id("engine")}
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
          <label htmlFor={id("vin")} className="text-app-label font-bold">
            {label("VIN", true)}
          </label>
          <MaskedInput
            id={id("vin")}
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
            id={id("vin-hint")}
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

      {receive ? (
        // Reception's step 1 (F2-F4): «Atrás» to the search and the save at the thumb.
        <ActionBar>
          <Link
            href={cancelHref}
            className={buttonVariants({
              variant: "outline",
              size: "lg",
              className: "px-4 sm:px-5",
            })}
          >
            <ArrowLeft aria-hidden="true" weight="bold" />
            Atrás
          </Link>
          {/* Both fit a 360 px phone: the arrow from 384 px. */}
          <Button
            type="submit"
            size="lg"
            pending={pending}
            className="flex-1 px-4 sm:px-7"
          >
            {pending ? "Guardando…" : "Guardar y seguir"}
            {!pending && (
              <ArrowRight
                aria-hidden="true"
                weight="bold"
                className="hidden min-[24rem]:block"
              />
            )}
          </Button>
        </ActionBar>
      ) : (
        <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
          <Button
            type="submit"
            size="lg"
            pending={pending}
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
      )}
      {elsewhere.notice}
    </form>
  );
  return withOwner ? (
    <div className="grid gap-8">
      <OwnerSlot
        form={formId}
        field="customerId"
        problem={errors.customerId}
        onChosen={() => clear("customerId")}
      />
      <Region className="grid gap-3">
        {/* With its owner only in reception's step 1, under the step's title (F2-F4). */}
        <RegionTitle
          as="h3"
          className="font-display text-app-heading font-extrabold"
        >
          Vehículo
        </RegionTitle>
        {drawnForm}
      </Region>
    </div>
  ) : (
    drawnForm
  );
}
