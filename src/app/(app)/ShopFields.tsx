"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MaskedInput } from "@/components/ui/masked-input";
import { Select } from "@/components/ui/select";
import { DefaultSubmit } from "@/components/ui/default-submit";
import { RELOAD } from "@/lib/answer";
import { CANTONS, PROVINCES } from "@/lib/costa-rica";
import { pasteGuard } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { FieldError } from "@/components/ui/field-error";
import {
  LandlineTag,
  LandlineWhatsapp,
  readsLandline,
} from "./LandlineWhatsapp";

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

// Uncontrolled; before the scripts «Ver cantones» sends the form back with the province's cantons, what was typed kept (F2-H).
export function ShopFields({
  defaults,
  error,
  onEdit,
  mark,
}: {
  defaults: ShopValues;
  error: (k: ShopField) => string | undefined;
  onEdit: (k: ShopField, v: string) => void;
  // Ajustes's «¿Este fijo tiene WhatsApp?» (F2-J3); a new shop sets it there.
  mark?: { defaultChecked: boolean; onChange: (on: boolean) => void };
}) {
  const live = useHydrated();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const [phone, setPhone] = useState(defaults.phone);
  const landline = !!mark && readsLandline(phone);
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
  const groups = PROVINCES.filter((p) => p.code === province);
  return (
    <>
      {!live && <DefaultSubmit />}
      <div className="grid gap-1.5">
        <Label htmlFor={id("name")}>Nombre del taller</Label>
        <Input
          id={id("name")}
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
          aria-describedby={nameError ? id("name-error") : undefined}
        />
        <ShopFieldError id={id("name-error")} text={nameError ?? undefined} />
      </div>

      <fieldset className="@container grid gap-1.5">
        <legend className="sr-only">Dónde está el taller</legend>
        {/* Side by side only where «Primero elija la provincia» fits whole. */}
        <div className="grid gap-5 @xl:grid-cols-2 @xl:gap-3">
          <div className="grid gap-1.5">
            <Label id={id("province-label")} htmlFor={id("province")}>
              Provincia
            </Label>
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-40 flex-1">
                <Select
                  id={id("province")}
                  name="province"
                  labelId={id("province-label")}
                  placeholder="Elija la provincia"
                  options={PROVINCES.map((p) => ({
                    value: p.code,
                    label: p.name,
                  }))}
                  defaultValue={defaults.province}
                  // A province chosen before the scripts ran is the one the canton list follows.
                  onValue={(v, adopted) => (adopted ? adopt(v) : choose(v))}
                  required
                  invalid={!!error("canton")}
                  describedBy={error("canton") ? id("canton-error") : undefined}
                />
              </div>
              {!live && (
                <Button
                  type="submit"
                  name={RELOAD}
                  value="cantones"
                  variant="outline"
                  formNoValidate
                  className="min-h-13 shrink-0"
                >
                  Ver cantones
                </Button>
              )}
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label id={id("canton-label")} htmlFor={id("canton")}>
              Cantón
            </Label>
            <Select
              // A new province starts the canton over.
              key={picks}
              id={id("canton")}
              name="canton"
              labelId={id("canton-label")}
              placeholder={
                province
                  ? "Elija el cantón"
                  : "Elija la provincia y toque «Ver cantones»"
              }
              waits={!province && "Primero elija la provincia"}
              // The province's, under its name, before the scripts too.
              options={CANTONS.filter((c) =>
                groups.some((p) => p.code === c.province),
              ).map((c) => ({
                value: c.code,
                label: c.name,
                group: PROVINCES.find((p) => p.code === c.province)?.name,
              }))}
              defaultValue={picks === 0 ? defaults.canton : ""}
              onValue={(v) => onEdit("canton", v)}
              search
              required
              invalid={!!error("canton")}
              describedBy={error("canton") ? id("canton-error") : undefined}
            />
          </div>
        </div>
        <ShopFieldError id={id("canton-error")} text={error("canton")} />
      </fieldset>

      <div className="grid gap-1.5">
        <div className="flex items-end gap-x-3">
          <Label htmlFor={id("phone")}>Teléfono del taller</Label>
          <LandlineTag landline={landline} />
        </div>
        <MaskedInput
          id={id("phone")}
          name="phone"
          format={PHONE}
          placeholder="Ej.: 2222-3333"
          autoComplete="tel"
          defaultValue={defaults.phone}
          onChange={(e) => {
            const typed = e.target.value;
            if (landline && !readsLandline(typed)) mark?.onChange(false);
            setPhone(typed);
            onEdit("phone", typed);
          }}
          onProblem={setPhoneProblem}
          required
          aria-invalid={phoneError ? true : undefined}
          aria-describedby={
            phoneError
              ? `${id("phone-error")} ${id("phone-hint")}`
              : id("phone-hint")
          }
        />
        <p id={id("phone-hint")} className="text-app-label text-ink-muted">
          8 dígitos, fijo o celular.
        </p>
        <ShopFieldError id={id("phone-error")} text={phoneError ?? undefined} />
        {mark && (
          <LandlineWhatsapp
            landline={landline}
            defaultChecked={mark.defaultChecked}
            onChecked={mark.onChange}
          />
        )}
      </div>
    </>
  );
}

function ShopFieldError({ id, text }: { id: string; text?: string }) {
  return text ? <FieldError id={id}>{text}</FieldError> : null;
}
