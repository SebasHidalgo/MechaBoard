"use client";

import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useActionState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { ID_TYPE_LABEL } from "@/lib/customer-display";
import { RETYPE_CUSTOMER } from "@/lib/customer-form";
import { LIMITS } from "@/lib/customers";
import { staleSafe } from "@/lib/stale-action";
import { cn } from "@/lib/utils";
import type { Existing, FieldErrors } from "@/shared/result";
import { createCustomerAction, updateCustomerAction } from "./actions";
import { Chevron } from "@/components/ui/chevron";
import { selectClass } from "@/components/ui/field";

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
export type CustomerValues = Record<
  Exclude<(typeof FIELDS)[number], "idChange"> | "hasWhatsapp",
  string
>;
const PERSON_TYPES = ["cedula_fisica", "dimex", "nite", "passport"] as const;

// Shown by the kind chosen, through CSS alone: the form works before the scripts.
const personOnly = "group-has-[[name=kind][value=company]:checked]/form:hidden";
const companyOnly =
  "hidden group-has-[[name=kind][value=company]:checked]/form:grid";
const companyWord =
  "hidden group-has-[[name=kind][value=company]:checked]/form:inline";
const whenChanging = "hidden group-has-[[name=idChange]:checked]/form:grid";

// New and edit customer (F2-D, docs/f2.md R1 to R3): a field's problem at the field, «Usar ese cliente» at the repeated one.
export function CustomerForm({
  shopId,
  customerId,
  formToken,
  initial,
  keptId,
  fromAddress,
  cancelHref,
}: {
  shopId: string;
  // Editing: the customer; new: none, and the form's one-time token instead.
  customerId?: string;
  formToken?: string;
  initial: CustomerValues;
  // Reception's edit: the stored identification it only sees the end of, kept unless changed.
  keptId: string | null;
  // A refusal sent before the scripts, read from the address by the page.
  fromAddress: { errors: FieldErrors; existing: Existing | null } | null;
  cancelHref: string;
}) {
  const [state, submit, pending] = useActionState(
    staleSafe(customerId ? updateCustomerAction : createCustomerAction),
    null,
  );
  const sent = state?.ok === false ? state.values : undefined;
  const v: CustomerValues = sent
    ? {
        ...initial,
        ...sent,
        hasWhatsapp: sent.hasWhatsapp ?? "",
      }
    : initial;
  const changeId = sent ? sent.idChange === "on" : false;
  const errors: FieldErrors =
    state?.ok === false
      ? (state.fieldErrors ?? {})
      : (fromAddress?.errors ?? {});
  const existing = state
    ? state.ok
      ? null
      : state.existing
    : fromAddress?.existing;
  const refused = refusalToast(state, FIELDS);
  const field = (name: (typeof FIELDS)[number]) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && `${name}-error`, HINTS[name] && `${name}-hint`]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const err = (name: (typeof FIELDS)[number]) =>
    errors[name] && (
      <div className="grid justify-items-start gap-2">
        <FieldError id={`${name}-error`}>{errors[name]}</FieldError>
        {existing?.field === name && (
          <Link
            href={`/app/clientes/${existing.id}`}
            className={buttonVariants({ variant: "ink", size: "sm" })}
          >
            Usar ese cliente
            <ArrowRight aria-hidden="true" weight="bold" />
          </Link>
        )}
      </div>
    );
  return (
    <form action={submit} className="group/form grid gap-6">
      {refused ? (
        <AnswerToast {...refused} id="cliente" stamp={state} />
      ) : state?.ok === false ? (
        <ToastGone id="cliente" stamp={state} />
      ) : (
        fromAddress && (
          <AnswerToast
            {...RETYPE_CUSTOMER}
            id="cliente"
            stamp="address"
            from={["campos", "repetido"]}
          />
        )
      )}
      <input type="hidden" name="shopId" value={shopId} />
      {customerId && (
        <input type="hidden" name="customerId" value={customerId} />
      )}
      {formToken && <input type="hidden" name="formToken" value={formToken} />}
      <fieldset disabled={pending} className="grid gap-6">
        <fieldset className="grid gap-2" {...field("kind")}>
          <legend className="text-app-label font-bold">Es</legend>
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
          <label htmlFor="name" className="text-app-label font-bold">
            <span className={personOnly}>Nombre completo</span>
            <span className={companyWord}>Razón social</span>
          </label>
          <Input
            id="name"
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
            <label htmlFor="phone" className="text-app-label font-bold">
              Teléfono
            </label>
            <Input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              defaultValue={v.phone}
              required
              maxLength={24}
              className="numeric"
              {...field("phone")}
            />
            <Hint name="phone" />
            {err("phone")}
          </div>
          <label className="flex min-h-tap cursor-pointer items-start gap-3 self-start rounded-control border-2 border-border-subtle bg-surface-paper px-3.5 py-3 has-checked:border-border-strong sm:mt-7">
            <input
              type="checkbox"
              name="hasWhatsapp"
              defaultChecked={v.hasWhatsapp === "on"}
              className="mt-0.5 size-6 shrink-0 cursor-pointer accent-ink"
            />
            <span className="grid gap-0.5">
              <span className="font-bold">Tiene WhatsApp</span>
              <span className="text-app-label text-ink-muted">
                Solo con esta marca le mandamos el comprobante por WhatsApp.
              </span>
            </span>
          </label>
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="email" className="text-app-label font-bold">
            Correo{" "}
            <span className="font-normal text-ink-muted">(opcional)</span>
          </label>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            defaultValue={v.email}
            maxLength={LIMITS.email}
            {...field("email")}
          />
          {err("email")}
        </div>

        <fieldset className="grid gap-3">
          <legend className="mb-3 text-app-label font-bold">
            <span className={personOnly}>
              Identificación{" "}
              <span className="font-normal text-ink-muted">(opcional)</span>
            </span>
            <span className={companyWord}>Cédula jurídica</span>
          </legend>
          {keptId && (
            <div className="grid gap-3 rounded-control border-2 border-border-subtle bg-surface-paper px-3.5 py-3">
              <input type="hidden" name="idKept" value="1" />
              <p className="numeric font-semibold">{keptId}</p>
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
          <div className={cn("grid gap-3", keptId && whenChanging)}>
            <div
              className={cn(
                "grid gap-x-4 gap-y-6 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]",
                personOnly,
              )}
            >
              <div className="grid content-start gap-1.5">
                <label htmlFor="idType" className="text-app-label font-bold">
                  Tipo
                </label>
                <span className="relative block">
                  <select
                    key={v.idType}
                    id="idType"
                    name="idType"
                    defaultValue={v.idType}
                    className={cn(selectClass, "min-h-13")}
                    {...field("idType")}
                  >
                    <option value="">Sin identificación</option>
                    {PERSON_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {ID_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  <Chevron />
                </span>
                {err("idType")}
              </div>
              <div className="grid content-start gap-1.5">
                <label htmlFor="idNumber" className="text-app-label font-bold">
                  Número
                </label>
                <Input
                  id="idNumber"
                  name="idNumber"
                  autoComplete="off"
                  defaultValue={v.idNumber}
                  maxLength={24}
                  className="numeric"
                  {...field("idNumber")}
                />
                <Hint name="idNumber" />
                {err("idNumber")}
              </div>
            </div>
            <div className={cn("gap-1.5", companyOnly)}>
              <label htmlFor="companyId" className="sr-only">
                Cédula jurídica
              </label>
              <Input
                id="companyId"
                name="companyId"
                autoComplete="off"
                inputMode="numeric"
                defaultValue={v.companyId}
                maxLength={24}
                className="numeric sm:max-w-xs"
                {...field("companyId")}
              />
              <Hint name="companyId" />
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
              <label htmlFor="contactName" className="text-app-label font-bold">
                Nombre
              </label>
              <Input
                id="contactName"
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
                htmlFor="contactPhone"
                className="text-app-label font-bold"
              >
                Su teléfono
              </label>
              <Input
                id="contactPhone"
                name="contactPhone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                defaultValue={v.contactPhone}
                maxLength={24}
                className="numeric"
                {...field("contactPhone")}
              />
              {err("contactPhone")}
            </div>
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <label htmlFor="notes" className="text-app-label font-bold">
            Notas <span className="font-normal text-ink-muted">(opcional)</span>
          </label>
          <Textarea
            id="notes"
            name="notes"
            defaultValue={v.notes}
            maxLength={LIMITS.notes}
            rows={3}
            {...field("notes")}
          />
          <Hint name="notes" />
          {err("notes")}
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
            : customerId
              ? "Guardar cambios"
              : "Guardar cliente"}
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

const HINTS: Partial<Record<(typeof FIELDS)[number], string>> = {
  phone: "8 dígitos de Costa Rica, o + y el código del país.",
  idNumber:
    "Cédula física: 9 dígitos (1-0234-0567). DIMEX: 11 o 12. NITE: 10. Pasaporte: letras y números.",
  companyId: "10 dígitos: 3-101-123456.",
  notes:
    "Solo las ve el personal del taller, nunca el cliente. Hasta 500 letras.",
};

function Hint({ name }: { name: keyof typeof HINTS }) {
  return (
    <p id={`${name}-hint`} className="text-app-label text-ink-muted">
      {HINTS[name]}
    </p>
  );
}
