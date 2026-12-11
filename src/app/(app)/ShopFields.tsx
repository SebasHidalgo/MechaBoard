"use client";

import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";
import { fieldClass } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MaskedInput } from "@/components/ui/masked-input";
import { CANTONS, PROVINCES } from "@/lib/costa-rica";
import { pasteGuard } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { FieldError } from "@/components/ui/field-error";

export type ShopField = "name" | "province" | "canton" | "phone";
export const SHOP_FIELDS: readonly ShopField[] = [
  "name",
  "province",
  "canton",
  "phone",
];
export type ShopValues = Record<ShopField, string>;
const PHONE = { kind: "phone", world: false } as const;

// A key that changes with every answer, so the fields (selects too) remount with what it sent back.
export function useAnswerKey(state: unknown) {
  const [seen, setSeen] = useState({ state, n: 0 });
  if (seen.state !== state) setSeen({ state, n: seen.n + 1 });
  return seen.n;
}

// Uncontrolled; before the scripts run the canton list holds every canton, grouped by province.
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
  // A paste that does not fit, said at the field until it changes.
  const [phoneProblem, setPhoneProblem] = useState<string | null>(null);
  const phoneError = phoneProblem ?? error("phone");
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const nameError = nameProblem ?? error("name");
  // Not bumped by adopting a province picked before the scripts ran, so its canton stays.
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
          onChange={(e) => {
            setNameProblem(null);
            onEdit("name", e.target.value);
          }}
          onPaste={pasteGuard((_, text) => setNameProblem(text))}
          maxLength={120}
          required
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "name-error" : undefined}
        />
        <ShopFieldError id="name-error" text={nameError ?? undefined} />
      </div>

      <fieldset className="grid gap-1.5">
        <legend className="sr-only">Dónde está el taller</legend>
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-3">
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
            {/* Always grouped: the chosen canton's option stays the same element, so it stays selected. */}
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
        <ShopFieldError id="canton-error" text={error("canton")} />
      </fieldset>

      <div className="grid gap-1.5">
        <Label htmlFor="phone">
          Teléfono del taller
          <span className="font-normal text-ink-muted">
            (8 dígitos, fijo o celular)
          </span>
        </Label>
        <MaskedInput
          id="phone"
          name="phone"
          format={PHONE}
          autoComplete="tel"
          defaultValue={defaults.phone}
          onChange={(e) => onEdit("phone", e.target.value)}
          onProblem={setPhoneProblem}
          required
          aria-invalid={phoneError ? true : undefined}
          aria-describedby={phoneError ? "phone-error" : undefined}
        />
        <ShopFieldError id="phone-error" text={phoneError ?? undefined} />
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
            "min-h-13 cursor-pointer appearance-none pr-9 invalid:text-ink-muted",
          )}
        >
          {children}
        </select>
        <CaretDown
          aria-hidden="true"
          weight="bold"
          className="pointer-events-none absolute top-1/2 right-2.5 size-5 -translate-y-1/2"
        />
      </div>
    </div>
  );
}

function ShopFieldError({ id, text }: { id: string; text?: string }) {
  return text ? <FieldError id={id}>{text}</FieldError> : null;
}
