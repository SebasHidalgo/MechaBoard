"use client";

import { OTHER_CHOICE, otherField } from "@/lib/vehicle-form";
import { useState } from "react";
import { FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { YearPicker } from "@/components/ui/year-picker";
import { CANTONS } from "@/lib/costa-rica";
import {
  COLOR_OPTIONS,
  COMMON_TYPES,
  FUEL_OPTIONS,
  TYPE_OPTIONS,
} from "@/lib/vehicle-options";

const SAN_JOSE = CANTONS.filter((c) => c.province === "1").map((c) => ({
  value: c.code,
  label: c.name,
}));
const MAKES = ["Toyota", "Nissan", "Hyundai", "Suzuki", "Mitsubishi"];
const MODELS: Record<string, string[]> = {
  Toyota: ["Hilux", "Corolla", "Rush", "Yaris"],
  Nissan: ["Frontier", "Sentra", "Kicks"],
};

// The guide's lists: every select of the app is this one component (docs/forms.md, "One select").
export function Lists() {
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  return (
    <div
      id="d-listas"
      className="grid max-w-3xl items-start gap-6 sm:grid-cols-2"
    >
      <div className="grid gap-1.5">
        <Label id="d-fuel-label" htmlFor="d-fuel">
          Combustible
          <span className="font-normal text-ink-muted">(opcional)</span>
        </Label>
        <Select
          id="d-fuel"
          name="fuel"
          labelId="d-fuel-label"
          placeholder="Elija el combustible"
          options={FUEL_OPTIONS}
          clearable
        />
      </div>
      <div className="grid gap-1.5">
        <Label id="d-canton-label" htmlFor="d-canton">
          Cantón
        </Label>
        <Select
          id="d-canton"
          name="canton"
          labelId="d-canton-label"
          placeholder="Elija el cantón"
          options={SAN_JOSE}
          search
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label id="d-type-label" htmlFor="d-type">
          Tipo de vehículo
        </Label>
        <Select
          id="d-type"
          name="type"
          labelId="d-type-label"
          placeholder="Elija el tipo"
          options={TYPE_OPTIONS}
          shown={[COMMON_TYPES]}
          more="Más tipos"
          search={false}
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label id="d-color-label" htmlFor="d-color">
          Color
          <span className="font-normal text-ink-muted">(opcional)</span>
        </Label>
        <Select
          id="d-color"
          name="color"
          labelId="d-color-label"
          placeholder="Elija el color"
          options={COLOR_OPTIONS}
          search={false}
          clearable
        />
      </div>
      <div className="grid gap-1.5">
        <Label id="d-make-label" htmlFor="d-make">
          Marca
        </Label>
        <Select
          id="d-make"
          name="make"
          labelId="d-make-label"
          placeholder="Ej.: Toyota"
          options={MAKES}
          native={{
            empty: "Elija la marca",
            value: OTHER_CHOICE.make,
            label: "Otra marca",
            name: otherField("make"),
            field: "Nombre de la marca",
          }}
          free={(typed) =>
            MAKES.some((m) => m.toLowerCase() === typed.toLowerCase())
              ? null
              : `Otra marca: «${typed}»`
          }
          value={make}
          onValue={(v, picked) => {
            if (!v.trim() || (picked && v !== make)) setModel("");
            setMake(v);
          }}
          clearable
        />
      </div>
      <div className="grid gap-1.5">
        <Label id="d-model-label" htmlFor="d-model">
          Modelo
        </Label>
        <Select
          id="d-model"
          name="model"
          labelId="d-model-label"
          placeholder="Ej.: Hilux"
          waits={!make.trim() && "Primero elija la marca"}
          options={MODELS[make] ?? []}
          native={{
            empty: "Elija el modelo",
            value: OTHER_CHOICE.model,
            label: "Otro modelo",
            name: otherField("model"),
            field: "Nombre del modelo",
          }}
          free={(typed) => `Otro modelo: «${typed}»`}
          value={model}
          onValue={(v) => setModel(v)}
          clearable
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="d-year">Año</Label>
        <YearPicker id="d-year" name="year" first={1950} last={2027} />
      </div>
      <div className="grid gap-1.5">
        <Label id="d-pay-label" htmlFor="d-pay">
          Forma de pago
        </Label>
        <Select
          id="d-pay"
          name="pay"
          labelId="d-pay-label"
          placeholder="Elija cómo pagó"
          options={[
            { value: "sinpe", label: "SINPE Móvil" },
            { value: "tarjeta", label: "Tarjeta" },
            { value: "efectivo", label: "Efectivo" },
          ]}
          invalid
          describedBy="d-pay-err"
          advance={false}
        />
        <FieldError id="d-pay-err">Elija cómo pagó.</FieldError>
      </div>
    </div>
  );
}
