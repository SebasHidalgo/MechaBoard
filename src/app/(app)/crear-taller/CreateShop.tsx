"use client";

import { ChevronDown } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CANTONS, PROVINCES, cantonLabel } from "@/lib/costa-rica";
import { cn } from "@/lib/utils";
import { createShop, type ShopState } from "../actions";

type Field = keyof NonNullable<ShopState["values"]>;

export function CreateShop() {
  const [state, action, pending] = useActionState<ShopState, FormData>(
    createShop,
    {},
  );
  // Controlled fields: the sign at the top follows them and the canton list follows the province.
  // Submitted through a transition, so React's form reset never puts the selects back.
  const [draft, setDraft] = useState({
    for: state,
    name: state.values?.name ?? "",
    province: state.values?.province ?? "",
    canton: state.values?.canton ?? "",
    phone: state.values?.phone ?? "",
    fixed: [] as Field[],
  });
  // A new answer from the server brings its values back and fresh errors.
  if (draft.for !== state)
    setDraft({
      for: state,
      name: state.values?.name ?? draft.name,
      province: state.values?.province ?? draft.province,
      canton: state.values?.canton ?? draft.canton,
      phone: state.values?.phone ?? draft.phone,
      fixed: [],
    });
  const set = (k: Field, v: string) =>
    setDraft((d) => ({
      ...d,
      [k]: v,
      ...(k === "province" && { canton: "" }),
      fixed: [...d.fixed, k, ...(k === "province" ? ["canton" as const] : [])],
    }));
  const error = (k: Field) =>
    draft.fixed.includes(k) ? undefined : state.errors?.[k];
  const cantons = CANTONS.filter((c) => c.province === draft.province);

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <Sign name={draft.name} canton={draft.canton} phone={draft.phone} />

      {/* Locked while the answer is on its way, so it never overwrites a later correction. */}
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre del taller</Label>
          <Input
            id="name"
            name="name"
            autoComplete="organization"
            value={draft.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={120}
            required
            aria-invalid={error("name") ? true : undefined}
            aria-describedby={error("name") ? "name-error" : undefined}
          />
          <FieldError id="name-error" text={error("name")} />
        </div>

        <fieldset className="grid gap-1.5">
          <legend className="sr-only">Dónde está el taller</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Picker
              id="province"
              label="Provincia"
              value={draft.province}
              onChange={(v) => set("province", v)}
              invalid={!!error("canton")}
            >
              <option value="" disabled>
                Provincia
              </option>
              {PROVINCES.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </Picker>
            <Picker
              id="canton"
              label="Cantón"
              value={draft.canton}
              onChange={(v) => set("canton", v)}
              disabled={!draft.province}
              invalid={!!error("canton")}
            >
              <option value="" disabled>
                Cantón
              </option>
              {cantons.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Picker>
          </div>
          <FieldError id="canton-error" text={error("canton")} />
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="phone">
            Teléfono del taller
            <span className="font-normal text-ink-muted">
              (8 dígitos, fijo o celular)
            </span>
          </Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={draft.phone}
            onChange={(e) => set("phone", e.target.value)}
            required
            aria-invalid={error("phone") ? true : undefined}
            aria-describedby={error("phone") ? "phone-error" : undefined}
          />
          <FieldError id="phone-error" text={error("phone")} />
        </div>
      </fieldset>

      {state.errors?.form && (
        <p
          role="alert"
          className="rounded-control border-3 border-danger bg-surface-raised p-3 font-semibold text-danger"
        >
          {state.errors.form}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? "Creando…" : "Crear taller"}
      </Button>
    </form>
  );
}

// The shop's sign over the door: ink board, yellow lettering, taped edge. Repeats the fields.
function Sign({
  name,
  canton,
  phone,
}: {
  name: string;
  canton: string;
  phone: string;
}) {
  const where = canton ? cantonLabel(canton) : "";
  return (
    <figure
      aria-hidden="true"
      className="overflow-hidden rounded-control border-3 border-border-strong"
    >
      <div className="surface-inverse px-4 pt-4 pb-3">
        <p
          className={cn(
            "font-display text-[1.75rem] leading-[0.95] font-black break-words font-stretch-92%",
            name.trim() ? "text-accent" : "text-ink-inverse-muted",
          )}
        >
          {name.trim() || "Su taller"}
        </p>
        <p className="mt-2 flex flex-wrap gap-x-3 text-app-label font-semibold text-ink-inverse">
          <span>{where || "Cantón"}</span>
          <span className="numeric">{phone.trim() || "0000-0000"}</span>
        </p>
      </div>
      <div className="h-2 hazard" />
    </figure>
  );
}

function Picker({
  id,
  label,
  value,
  onChange,
  disabled,
  invalid,
  children,
}: {
  id: "province" | "canton";
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  invalid: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-app-label font-semibold">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          name={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "canton-error" : undefined}
          className={cn(
            fieldClass,
            "h-12 cursor-pointer appearance-none pr-9 invalid:text-ink-muted",
          )}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          strokeWidth={2.5}
          className="pointer-events-none absolute top-1/2 right-2.5 size-5 -translate-y-1/2"
        />
      </div>
    </div>
  );
}

function FieldError({ id, text }: { id: string; text?: string }) {
  if (!text) return null;
  return (
    <p id={id} className="text-app-label font-semibold text-danger">
      {text}
    </p>
  );
}
