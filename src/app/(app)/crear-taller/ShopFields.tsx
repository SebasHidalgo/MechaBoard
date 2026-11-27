"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { fieldClass } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CANTONS, PROVINCES } from "@/lib/costa-rica";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";

export type ShopField = "name" | "province" | "canton" | "phone";
export type ShopValues = Record<ShopField, string>;

// The fields' key: every answer mounts them again from what it sent back, so React's form reset
// returns each one (the selects too) to it, even when the same values come back.
export function useAnswerKey(state: unknown) {
  const [seen, setSeen] = useState({ state, n: 0 });
  if (seen.state !== state) setSeen({ state, n: seen.n + 1 });
  return seen.n;
}

// The shop's name, place and phone, for creating a shop and for Ajustes. Uncontrolled, so the
// browser posts them before the page's scripts arrive; until then the canton list holds every
// canton under its province, and afterwards it follows the province chosen.
export function ShopFields({
  defaults,
  error,
  onEdit,
}: {
  defaults: ShopValues;
  error: (k: ShopField) => string | undefined;
  onEdit: (k: ShopField, v: string) => void;
}) {
  const live = useHydrated();
  const [province, setProvince] = useState(defaults.province);
  // Bumped only when the person picks a province: the canton list starts over. A province
  // picked before the scripts ran is adopted without it, so the canton picked with it stays.
  const [picks, setPicks] = useState(0);
  const choose = (v: string) => {
    setProvince(v);
    setPicks((n) => n + 1);
    onEdit("province", v);
    onEdit("canton", "");
  };
  const adopt = (v: string) => {
    if (v === province) return;
    setProvince(v);
    onEdit("province", v);
  };
  const groups = PROVINCES.filter((p) => !live || p.code === province);
  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor="name">Nombre del taller</Label>
        <Input
          id="name"
          name="name"
          autoComplete="organization"
          defaultValue={defaults.name}
          onChange={(e) => onEdit("name", e.target.value)}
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
            defaultValue={defaults.province}
            // A province chosen before the scripts ran is the one the canton list follows.
            sync={adopt}
            onChange={choose}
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
            // A new province starts the canton over.
            key={picks}
            id="canton"
            label="Cantón"
            defaultValue={picks === 0 ? defaults.canton : ""}
            onChange={(v) => onEdit("canton", v)}
            disabled={live && !province}
            invalid={!!error("canton")}
          >
            <option value="" disabled>
              Cantón
            </option>
            {/* Grouped before and after the scripts run: the chosen canton's option stays the same
                element, so the browser keeps it selected when the other provinces leave. */}
            {groups.map((p) => (
              <optgroup key={p.code} label={p.name}>
                {CANTONS.filter((c) => c.province === p.code).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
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
          defaultValue={defaults.phone}
          onChange={(e) => onEdit("phone", e.target.value)}
          required
          aria-invalid={error("phone") ? true : undefined}
          aria-describedby={error("phone") ? "phone-error" : undefined}
        />
        <FieldError id="phone-error" text={error("phone")} />
      </div>
    </>
  );
}

function Picker({
  id,
  label,
  defaultValue,
  onChange,
  sync,
  disabled,
  invalid,
  children,
}: {
  id: "province" | "canton";
  label: string;
  defaultValue: string;
  onChange: (v: string) => void;
  sync?: (v: string) => void;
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
          ref={(el) => {
            if (el && sync) sync(el.value);
          }}
          defaultValue={defaultValue}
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
