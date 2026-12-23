"use client";

import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useKept } from "@/components/kept-form";
import { useSavedElsewhere, type Saved } from "@/components/saved-elsewhere";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { groupLegendClass, legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { PressButton } from "@/components/ui/press-button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { ID_TYPE_LABEL } from "@/lib/customer-display";
import { customerFieldErrors, ID_EXAMPLE, ID_HINT } from "@/lib/customer-form";
import { LIMITS, type IdType } from "@/lib/customers";
import { customerParts, type CustomerFormValues } from "@/lib/form-parts";
import { phoneE164 } from "@/lib/normalize";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import type { Existing } from "@/shared/result";
import {
  checkRepeatAction,
  createCustomerAction,
  updateCustomerAction,
} from "./actions";
import type { NewOwnerOf } from "../vehiculos/owner";
import { useEmailTwin } from "./email-twin";
import {
  LandlineTag,
  LandlineWhatsapp,
  readsLandline,
} from "../../LandlineWhatsapp";

const FIELDS = [
  "kind",
  "name",
  "phone",
  "email",
  "idType",
  "idNumber",
  "companyId",
  "idChange",
  "contactName",
  "contactPhone",
  "notes",
] as const;
type Field = (typeof FIELDS)[number];
export type CustomerValues = Omit<CustomerFormValues, "idChange" | "keptId">;
const NO_PARTS: typeof customerParts = [];
const PERSON_TYPES = ["cedula_fisica", "dimex", "nite", "passport"] as const;
// A change to one field also takes away the errors it decided.
const LINKED = {
  kind: ["idType", "idNumber", "companyId", "idChange", "contactName"],
  idType: ["idNumber"],
  idChange: ["idType", "idNumber", "companyId"],
} as const;
const PHONE = { kind: "phone", world: true } as const;
const COMPANY_ID = { kind: "id", type: "cedula_juridica" } as const;
// How long the form waits once a value is whole before it asks who has it.
const PAUSE = 400;

// Shown by the kind chosen, through CSS alone: the form works before the scripts.
const personOnly = "group-has-[[name=kind][value=company]:checked]/form:hidden";
const companyOnly =
  "hidden group-has-[[name=kind][value=company]:checked]/form:grid";
const companyWord =
  "hidden group-has-[[name=kind][value=company]:checked]/form:inline";
const whenChanging = "hidden group-has-[[name=idChange]:checked]/form:grid";
// The number's hint follows the type, by the select's name (kept with scripts too); Tailwind reads `_` as a space.
const hintFor: Record<(typeof PERSON_TYPES)[number], string> = {
  cedula_fisica:
    "hidden group-has-[[name=idType]_option[value$=fisica]:checked]/form:inline",
  dimex:
    "hidden group-has-[[name=idType]_option[value=dimex]:checked]/form:inline",
  nite: "hidden group-has-[[name=idType]_option[value=nite]:checked]/form:inline",
  passport:
    "hidden group-has-[[name=idType]_option[value=passport]:checked]/form:inline",
};

const digits = (s: string) => s.replace(/\D/g, "").length;

// Whole enough to ask about: a fixed length right away; a length that varies once the field is left.
function whole(
  field: "phone" | "idNumber" | "companyId",
  value: string,
  type: IdType | null,
  left: boolean,
) {
  if (field === "phone")
    return value.trim().startsWith("+")
      ? left && !!phoneE164(value)
      : digits(value) === 8 && !!phoneE164(value);
  if (field === "companyId") return digits(value) === 10;
  switch (type) {
    case "cedula_fisica":
      return digits(value) === 9;
    case "nite":
      return digits(value) === 10;
    case "dimex":
      return digits(value) === 12 || (left && digits(value) === 11);
    case "passport":
      return left && value.trim().length >= 3;
    default:
      return false;
  }
}

function phoneHint(typed: string) {
  if (!typed.trim())
    return "8 dígitos de Costa Rica, o + y el código del país.";
  return typed.trim().startsWith("+")
    ? "Con + y el código del país, hasta 15 dígitos."
    : "8 dígitos de Costa Rica.";
}

// New and edit customer (F2-D, F2-D2; docs/f2.md R1 to R3): a field's problem at the field, «Usar ese cliente» at the repeated one.
export function CustomerForm({
  shopId,
  customerId,
  formToken,
  initial,
  keptId,
  saved,
  cancelHref,
  forOwner,
}: {
  shopId: string;
  // Editing: the customer; new: none, and the form's one-time token instead.
  customerId?: string;
  formToken?: string;
  initial: CustomerValues;
  // Reception's edit: the stored identification it only sees the end of (or nothing of), kept unless changed.
  keptId: string | null;
  // Editing: who saved it last, at which revision, and who this is.
  saved?: Omit<Saved<CustomerFormValues>, "values"> & { me: string };
  cancelHref: string;
  // A vehicle's new owner (F2-F2): saved, it is chosen in the vehicle's form.
  forOwner?: NewOwnerOf;
}) {
  const kept = useKept();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, pending] = useActionState(
    staleSafe(customerId ? updateCustomerAction : createCustomerAction),
    kept.answer,
  );
  const { errors, onChange, onPaste, setProblem } = useFieldErrors(
    state,
    LINKED,
  );
  const elsewhere = useSavedElsewhere({
    form,
    parts: customerId ? customerParts : NO_PARTS,
    what: "este cliente",
    now: {
      values: { ...initial, idChange: "", keptId: keptId ?? "" },
      revision: saved?.revision,
      by: saved?.by ?? null,
    },
    me: saved?.me ?? "",
    page: `/app/clientes/${customerId}/editar`,
    state,
    pending,
  });
  const { drawn, sent } = elsewhere;
  const v: CustomerValues = sent
    ? { ...drawn, ...sent, landlineWhatsapp: sent.landlineWhatsapp ?? "" }
    : drawn;
  const changeId = sent ? sent.idChange === "on" : false;
  const [idType, setIdType] = useState<IdType | null>(
    (v.idType || null) as IdType | null,
  );
  const [phone, setPhone] = useState(v.phone);
  const live = useHydrated();
  // In place, with scripts: the vehicle's form waits beside it and takes the answer.
  const inPlace = live ? forOwner : undefined;
  const [leaving, setLeaving] = useState(false);
  const created = state?.ok ? state.data : undefined;
  const onCreated = useEffectEvent(() => {
    if (created) inPlace?.onCreated(created);
  });
  useEffect(() => onCreated(), [created]);
  // Who has what was typed, as the live check found it; gone when its field changes.
  const [found, setFound] = useState<Partial<Record<Field, Existing>>>({});
  const asked = useRef<Partial<Record<Field, string>>>({});
  const timers = useRef<Partial<Record<Field, ReturnType<typeof setTimeout>>>>(
    {},
  );
  useEffect(() => {
    const t = timers.current;
    return () => Object.values(t).forEach(clearTimeout);
  }, []);
  const existing = (name: Field) =>
    found[name] ??
    (state?.ok === false && state.existing?.field === name
      ? state.existing
      : undefined);
  const refused = elsewhere.said ? null : refusalToast(state, FIELDS);
  const emailTwin = useEmailTwin(shopId, customerId);

  const check = (
    field: "phone" | "idNumber" | "companyId",
    value: string,
    left: boolean,
  ) => {
    clearTimeout(timers.current[field]);
    const type = field === "companyId" ? "cedula_juridica" : idType;
    if (!whole(field, value, field === "phone" ? null : type, left)) return;
    const key = `${type}:${value}`;
    if (asked.current[field] === key) return;
    timers.current[field] = setTimeout(
      async () => {
        asked.current[field] = key;
        const form = new FormData();
        form.set("shopId", shopId);
        if (customerId) form.set("customerId", customerId);
        if (field === "phone") form.set("phone", value);
        else {
          form.set("idType", type ?? "");
          form.set("idNumber", value);
        }
        const answer = await checkRepeatAction(form).catch(() => null);
        // Changed meanwhile: this answer is about a value no longer there.
        if (asked.current[field] !== key || !answer?.ok || !answer.data) return;
        if ("limited" in answer.data) {
          setProblem(
            field,
            customerFieldErrors([`${field}.limite`])[field] ?? null,
          );
          return;
        }
        const hit = answer.data.existing;
        setProblem(
          field,
          customerFieldErrors([`${field}.repetido`], hit)[field] ?? null,
        );
        setFound((f) => ({ ...f, [field]: { field, ...hit } }));
      },
      left ? 0 : PAUSE,
    );
  };
  // A number that no longer fits the type chosen goes (docs/forms.md, "Fields that react").
  const onIdType = (next: string) => {
    const type = (next || null) as IdType | null;
    setIdType(type);
    const el = form.current?.elements.namedItem("idNumber");
    if (
      el instanceof HTMLInputElement &&
      el.value &&
      !(type && whole("idNumber", el.value, type, true))
    ) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  const changed = (e: FormEvent<HTMLFormElement>) => {
    onChange(e);
    const name = (e.target as { name?: string }).name as Field | undefined;
    if (!name) return;
    if (name in asked.current) delete asked.current[name];
    setFound((f) => {
      if (!(name in f)) return f;
      const next = { ...f };
      delete next[name];
      return next;
    });
  };

  const field = (name: Field, hint?: string | false) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && id(`${name}-error`), hint && id(hint)]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: Field) => {
    const who = errors[name] ? existing(name) : undefined;
    return (
      errors[name] && (
        <div className="grid justify-items-start gap-2">
          <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
          {who &&
            (inPlace ? (
              <Button
                type="button"
                variant="ink"
                size="sm"
                onClick={() => inPlace.onUse(who)}
              >
                Usar ese cliente
                <ArrowRight aria-hidden="true" weight="bold" />
              </Button>
            ) : (
              <Link
                href={
                  forOwner
                    ? forOwner.chosenHref(who.id)
                    : `/app/clientes/${who.id}`
                }
                data-leaves-form
                className={buttonVariants({ variant: "ink", size: "sm" })}
              >
                Usar ese cliente
                <ArrowRight aria-hidden="true" weight="bold" />
              </Link>
            ))}
        </div>
      )
    );
  };
  const landline = readsLandline(phone);

  return (
    <form
      ref={form}
      action={submit}
      onInput={changed}
      onPaste={onPaste}
      onChange={changed}
      className="group/form grid gap-6"
    >
      {refused ? (
        <AnswerToast {...refused} id="cliente" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="cliente" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      {customerId && (
        <input type="hidden" name="customerId" value={customerId} />
      )}
      {formToken && <input type="hidden" name="formToken" value={formToken} />}
      {forOwner &&
        Object.entries(forOwner.fields).map(([k, value]) => (
          <input key={k} type="hidden" name={k} value={value} />
        ))}
      {inPlace && <input type="hidden" name="enSitio" value="1" />}
      {elsewhere.hidden}
      {elsewhere.comparison}
      <fieldset disabled={pending} className="grid gap-6">
        <fieldset className="grid gap-2" {...field("kind")}>
          <legend className={legendClass}>Es</legend>
          <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
            {(
              [
                ["person", "Persona"],
                ["company", "Empresa"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-tap cursor-pointer items-center justify-center rounded-control border-2 border-border-strong bg-surface-raised px-3 font-bold transition-colors duration-(--duration-fast) ease-standard has-checked:bg-surface-inverse has-checked:text-ink-inverse has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
              >
                <input
                  type="radio"
                  name="kind"
                  value={value}
                  defaultChecked={(v.kind || "person") === value}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
          {err("kind")}
        </fieldset>

        <div className="grid gap-1.5">
          <label htmlFor={id("name")} className="text-app-label font-bold">
            <span className={personOnly}>Nombre completo</span>
            <span className={companyWord}>Razón social</span>
          </label>
          <Input
            id={id("name")}
            name="name"
            autoComplete="off"
            defaultValue={v.name}
            required
            maxLength={LIMITS.name}
            {...field("name")}
          />
          {err("name")}
        </div>

        <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <div className="flex items-end gap-x-3">
              <label htmlFor={id("phone")} className="text-app-label font-bold">
                Teléfono
              </label>
              <LandlineTag landline={landline} />
            </div>
            <MaskedInput
              id={id("phone")}
              name="phone"
              format={PHONE}
              autoComplete="off"
              defaultValue={v.phone}
              placeholder="Ej.: 8888-1234"
              required
              className="numeric"
              onChange={(e) => {
                setPhone(e.currentTarget.value);
                check("phone", e.currentTarget.value, false);
              }}
              onBlur={(e) => check("phone", e.currentTarget.value, true)}
              onProblem={(p) => setProblem("phone", p)}
              {...field("phone", "phone-hint")}
            />
            <p id={id("phone-hint")} className="text-app-label text-ink-muted">
              {phoneHint(phone)}
            </p>
            {err("phone")}
            <LandlineWhatsapp
              landline={landline}
              defaultChecked={v.landlineWhatsapp === "on"}
            />
          </div>
        </div>

        <div className="grid gap-1.5">
          <label htmlFor={id("email")} className="text-app-label font-bold">
            Correo{" "}
            <span className="font-normal text-ink-muted">(opcional)</span>
          </label>
          <Input
            id={id("email")}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            defaultValue={v.email}
            placeholder="Ej.: nombre@correo.com"
            maxLength={LIMITS.email}
            onChange={(e) => emailTwin.typed(e.currentTarget.value)}
            {...field("email", emailTwin.shown && "email-twin")}
          />
          {err("email")}
          {emailTwin.said(id("email-twin"))}
        </div>

        <fieldset className="grid gap-3">
          {/* A company's legend is its one field's label: as near as any label. */}
          <legend
            className={cn(
              groupLegendClass,
              "group-has-[[name=kind][value=company]:checked]/form:mb-1.5",
            )}
          >
            <span className={personOnly}>
              Identificación{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </span>
            <span className={companyWord}>Cédula jurídica</span>
          </legend>
          {drawn.keptId && (
            <div className="grid gap-3 rounded-control border-2 border-border-subtle bg-surface-paper px-3.5 py-3">
              <input type="hidden" name="idKept" value="1" />
              <input type="hidden" name="keptId" value={drawn.keptId} />
              <p className="numeric font-semibold">{drawn.keptId}</p>
              <label className="flex min-h-tap cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  name="idChange"
                  defaultChecked={changeId}
                  className="size-6 shrink-0 cursor-pointer accent-ink"
                  {...field("idChange")}
                />
                <span className="font-semibold">Cambiar la identificación</span>
              </label>
              {err("idChange")}
            </div>
          )}
          <div className={cn("grid gap-3", drawn.keptId && whenChanging)}>
            <div
              className={cn(
                "grid gap-x-4 gap-y-6 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]",
                personOnly,
              )}
            >
              <div className="grid content-start gap-1.5">
                <label
                  id={id("idType-label")}
                  htmlFor={id("idType")}
                  className="text-app-label font-bold"
                >
                  Tipo
                </label>
                <Select
                  key={v.idType}
                  id={id("idType")}
                  name="idType"
                  labelId={id("idType-label")}
                  placeholder="Elija el tipo"
                  options={PERSON_TYPES.map((t) => ({
                    value: t,
                    label: ID_TYPE_LABEL[t],
                  }))}
                  defaultValue={v.idType}
                  onValue={onIdType}
                  clearable
                  invalid={!!errors.idType}
                  describedBy={errors.idType ? id("idType-error") : undefined}
                />
                {err("idType")}
              </div>
              <div className="grid content-start gap-1.5">
                <label
                  htmlFor={id("idNumber")}
                  className="text-app-label font-bold"
                >
                  Número
                </label>
                <MaskedInput
                  id={id("idNumber")}
                  name="idNumber"
                  format={{ kind: "id", type: idType }}
                  autoComplete="off"
                  defaultValue={v.idNumber}
                  // Waits for its type once the scripts run; before them, typed as it comes.
                  disabled={live && !idType}
                  placeholder={
                    idType
                      ? ID_EXAMPLE[idType]
                      : live
                        ? "Primero elija el tipo"
                        : undefined
                  }
                  className="numeric"
                  onChange={(e) =>
                    check("idNumber", e.currentTarget.value, false)
                  }
                  onBlur={(e) => check("idNumber", e.currentTarget.value, true)}
                  onProblem={(p) => setProblem("idNumber", p)}
                  {...field("idNumber", "idNumber-hint")}
                />
                <p
                  id={id("idNumber-hint")}
                  className="text-app-label text-ink-muted"
                >
                  {PERSON_TYPES.map((t) => (
                    <span key={t} className={hintFor[t]}>
                      {ID_HINT[t]}
                    </span>
                  ))}
                </p>
                {err("idNumber")}
              </div>
            </div>
            <div className={cn("gap-1.5", companyOnly)}>
              <label htmlFor={id("companyId")} className="sr-only">
                Cédula jurídica
              </label>
              <MaskedInput
                id={id("companyId")}
                name="companyId"
                format={COMPANY_ID}
                autoComplete="off"
                defaultValue={v.companyId}
                placeholder={ID_EXAMPLE.cedula_juridica}
                className="numeric sm:max-w-xs"
                onChange={(e) =>
                  check("companyId", e.currentTarget.value, false)
                }
                onBlur={(e) => check("companyId", e.currentTarget.value, true)}
                onProblem={(p) => setProblem("companyId", p)}
                {...field("companyId", "companyId-hint")}
              />
              <p
                id={id("companyId-hint")}
                className="text-app-label text-ink-muted"
              >
                {ID_HINT.cedula_juridica}
              </p>
              {err("companyId")}
            </div>
          </div>
        </fieldset>

        <fieldset
          className={cn(
            "gap-4 rounded-control border-2 border-border-subtle bg-surface-paper p-4",
            companyOnly,
          )}
        >
          <legend className="px-1 text-app-label font-bold">
            Persona de contacto{" "}
            <span className="font-normal text-ink-muted">(opcional)</span>
          </legend>
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <label
                htmlFor={id("contactName")}
                className="text-app-label font-bold"
              >
                Nombre
              </label>
              <Input
                id={id("contactName")}
                name="contactName"
                autoComplete="off"
                defaultValue={v.contactName}
                maxLength={LIMITS.name}
                {...field("contactName")}
              />
              {err("contactName")}
            </div>
            <div className="grid content-start gap-1.5">
              <label
                htmlFor={id("contactPhone")}
                className="text-app-label font-bold"
              >
                Su teléfono
              </label>
              <MaskedInput
                id={id("contactPhone")}
                name="contactPhone"
                format={PHONE}
                autoComplete="off"
                defaultValue={v.contactPhone}
                placeholder="Ej.: 8888-1234"
                className="numeric"
                onProblem={(p) => setProblem("contactPhone", p)}
                {...field("contactPhone")}
              />
              {err("contactPhone")}
            </div>
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <label htmlFor={id("notes")} className="text-app-label font-bold">
            Notas <span className="font-normal text-ink-muted">(opcional)</span>
          </label>
          <Textarea
            id={id("notes")}
            name="notes"
            defaultValue={v.notes}
            maxLength={LIMITS.notes}
            rows={3}
            {...field("notes", "notes-hint")}
          />
          <p id={id("notes-hint")} className="text-app-label text-ink-muted">
            Solo las ve el personal del taller, nunca el cliente. Hasta 500
            letras.
          </p>
          {err("notes")}
        </div>
      </fieldset>
      {elsewhere.notice}

      <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
        <PressButton
          type="submit"
          size="lg"
          pending={pending}
          className="w-full sm:w-auto"
        >
          {pending
            ? "Guardando…"
            : customerId
              ? "Guardar cambios"
              : "Guardar cliente"}
        </PressButton>
        {inPlace ? (
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="w-full sm:w-auto"
            onClick={() =>
              kept.dirty() ? setLeaving(true) : inPlace.onCancel()
            }
          >
            Cancelar
          </Button>
        ) : (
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
        )}
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        eyebrow="Se pierden los cambios"
        title="¿Dejar este cliente sin guardar?"
        description="El vehículo sigue como estaba."
        confirmLabel="Dejarlo"
        cancelLabel="Seguir con el cliente"
        onSuccess={() => inPlace?.onCancel()}
      />
    </form>
  );
}
