"use client";

import { useActionState, useId, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { chosenText, fold, OTHER_CHOICE, otherField } from "@/lib/vehicle-form";
import { addEntryAction } from "../../../catalog-actions";

const FIELDS = ["make", "model"];

// A model for the catalog, of a make it has or of a new one, spelled as the shops will read it.
export function AddForm({
  entry,
  shown,
  make: typedMake,
  model,
  makes,
  kind,
  makeAlone,
}: {
  entry: string;
  shown: number;
  make: string;
  model: string;
  makes: string[];
  kind: string;
  makeAlone: boolean;
}) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const [state, action, pending] = useActionState(
    staleSafe(addEntryAction),
    useKept().answer,
  );
  const sent = state?.ok === false ? state.values : undefined;
  const [make, setMake] = useState(
    (sent && chosenText(sent, "make")) ?? typedMake,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const refused = refusalToast(state, FIELDS);
  const isNew = !!make.trim() && !makes.some((m) => fold(m) === fold(make));
  const errorOf = (name: string) =>
    errors[name] && (
      <FieldError id={id(`${name}-error`)}>{errors[name]}</FieldError>
    );
  const describedBy = (name: string, hint?: string) =>
    [errors[name] && id(`${name}-error`), hint && id(hint)]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <form
      action={action}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
      noValidate
      className="grid gap-5"
    >
      {refused ? (
        <AnswerToast {...refused} id="agregar" stamp={state} />
      ) : (
        state && <ToastGone id="agregar" stamp={state} />
      )}
      <input type="hidden" name="entry" value={entry} />
      <input type="hidden" name="shown" value={shown} />
      <div className="grid gap-1.5">
        <Label id={id("make-label")} htmlFor={id("make")}>
          Marca
        </Label>
        <Select
          id={id("make")}
          name="make"
          labelId={id("make-label")}
          placeholder="Ej.: Toyota"
          options={makes}
          native={{
            empty: "Elija la marca",
            value: OTHER_CHOICE.make,
            label: "Una marca nueva",
            name: otherField("make"),
            field: "Nombre de la marca nueva",
          }}
          free={(typed) =>
            makes.some((m) => fold(m) === fold(typed))
              ? null
              : `Marca nueva: «${typed}»`
          }
          value={make}
          onValue={setMake}
          maxLength={60}
          disabled={pending}
          invalid={!!errors.make}
          describedBy={describedBy("make", isNew ? "make-hint" : undefined)}
        />
        {errorOf("make")}
        {isNew && (
          <p id={id("make-hint")} className="text-app-label text-ink-muted">
            El catálogo no la tiene: entra como marca nueva, con este modelo.
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id("model")}>Modelo</Label>
        <Input
          id={id("model")}
          name="model"
          autoComplete="off"
          placeholder="Ej.: Hilux"
          defaultValue={sent?.model ?? model}
          disabled={pending}
          maxLength={60}
          aria-invalid={errors.model ? true : undefined}
          aria-describedby={describedBy("model", "model-hint")}
        />
        {errorOf("model")}
        <p id={id("model-hint")} className="text-app-label text-ink-muted">
          Así lo van a leer los talleres. Se ofrece para {kind}.
          {makeAlone &&
            " El taller escribió solo la marca: sus vehículos reciben la marca, y el modelo solo si estaba en lo que escribió."}
        </p>
      </div>
      <Button type="submit" size="lg" className="w-full" pending={pending}>
        Agregar al catálogo
      </Button>
    </form>
  );
}
