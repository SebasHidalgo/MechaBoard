import { describe, expect, it } from "vitest";
import { BASE, baseIn, compareForms, type FormPart } from "@/lib/form-changes";
import {
  customerParts,
  estimateParts,
  profileParts,
  shopParts,
  vehicleParts,
} from "@/lib/form-parts";

// Two saves of one form (docs/forms.md, "Someone else's save"): what is theirs, what is mine, and what is lost by neither.

type V = { name: string; phone: string; type: string; model: string };
const PARTS: FormPart<V>[] = [
  { fields: ["name"], rows: [{ label: "Nombre", shown: (v) => v.name }] },
  {
    fields: ["phone"],
    rows: [{ label: "Teléfono", shown: (v) => v.phone.replace(/\D/g, "") }],
  },
  {
    fields: ["type", "model"],
    rows: [
      { label: "Tipo", shown: (v) => v.type },
      { label: "Modelo", shown: (v) => v.model },
    ],
  },
];
const base: V = { name: "Ana", phone: "8888-1234", type: "Auto", model: "Rio" };

describe("compareForms", () => {
  it("keeps both people's changes when they are to different fields, and lists each", () => {
    const got = compareForms(
      PARTS,
      base,
      { ...base, phone: "8888-9999" },
      { ...base, name: "Ana Ñ" },
    );
    expect(got.merged).toEqual({ ...base, phone: "8888-9999", name: "Ana Ñ" });
    expect(got.rows).toEqual([
      { label: "Nombre", theirs: "Ana", mine: "Ana Ñ" },
    ]);
    expect(got.also).toEqual([{ label: "Teléfono", value: "88889999" }]);
  });

  it("shows the two versions of a field both changed, and mine is the one merged", () => {
    const got = compareForms(
      PARTS,
      base,
      { ...base, name: "Ana Mora" },
      { ...base, name: "Ana Ñ" },
    );
    expect(got.merged.name).toBe("Ana Ñ");
    expect(got.rows).toEqual([
      { label: "Nombre", theirs: "Ana Mora", mine: "Ana Ñ" },
    ]);
    expect(got.also).toEqual([]);
  });

  it("never mixes fields that only make sense together: a change to one is a change to all", () => {
    const got = compareForms(
      PARTS,
      base,
      { ...base, type: "Moto", model: "CB190" },
      { ...base, model: "Soul" },
    );
    expect(got.merged).toEqual({ ...base, model: "Soul" });
    expect(got.rows.map((r) => r.label)).toEqual(["Tipo", "Modelo"]);
  });

  it("the same change made twice, or a value only written another way, is no conflict", () => {
    const both = { ...base, name: "Ana Ñ" };
    expect(
      compareForms(PARTS, base, both, { ...both, phone: "88881234 " }),
    ).toMatchObject({ rows: [], also: [], merged: both });
  });

  it("an empty value is said, never blank", () => {
    const got = compareForms(PARTS, base, base, { ...base, name: "  " });
    expect(got.rows).toEqual([
      { label: "Nombre", theirs: "Ana", mine: "Nada" },
    ]);
  });
});

describe("what a form sends of how it was drawn", () => {
  it("is read back, and is none when a field is missing", () => {
    const sent = Object.fromEntries(
      Object.entries(base).map(([k, v]) => [`${BASE}${k}`, v]),
    );
    expect(baseIn(sent, Object.keys(base) as (keyof V)[])).toEqual(base);
    delete sent[`${BASE}phone`];
    expect(baseIn(sent, Object.keys(base) as (keyof V)[])).toBeNull();
  });
});

describe("each form's parts cover every field it sends", () => {
  it("the customer's, the identification as each role reads it", () => {
    const v = {
      kind: "person",
      name: "Ana",
      phone: "2222-3333",
      landlineWhatsapp: "",
      email: "",
      idType: "",
      idNumber: "",
      companyId: "",
      contactName: "",
      contactPhone: "",
      notes: "",
      keptId: "Cédula física •••1234",
      idChange: "",
    };
    const shown = compareForms(customerParts, v, v, {
      ...v,
      idChange: "on",
      idType: "cedula_fisica",
      idNumber: "1-0234-0567",
      landlineWhatsapp: "on",
    });
    expect(shown.rows).toEqual([
      { label: "WhatsApp en el fijo", theirs: "No", mine: "Sí" },
      {
        label: "Identificación",
        theirs: "Cédula física •••1234",
        mine: "Cédula física 1-0234-0567",
      },
    ]);
    expect(customerParts.flatMap((p) => p.fields).sort()).toEqual(
      Object.keys(v).sort(),
    );
    // Reception's page never showed the number: what it types in a field it did not open changes nothing.
    expect(
      compareForms(customerParts, v, v, { ...v, idNumber: "9" }).rows,
    ).toEqual([]);
  });

  it("the vehicle's, its make and model with its type", () => {
    const v = {
      plate: "ABC-123",
      noPlate: "",
      type: "automobile",
      make: "Kia",
      makeOther: "",
      model: "Rio",
      modelOther: "",
      year: "2015",
      color: "red",
      fuel: "",
      engine: "",
      vin: "",
    };
    expect(vehicleParts.flatMap((p) => p.fields).sort()).toEqual(
      Object.keys(v).sort(),
    );
    const got = compareForms(
      vehicleParts,
      v,
      { ...v, color: "blue" },
      { ...v, make: "Honda", model: "Fit" },
    );
    expect(got.merged).toMatchObject({ color: "blue", make: "Honda" });
    expect(got.also).toEqual([{ label: "Color", value: "Azul" }]);
    expect(got.rows).toEqual([
      { label: "Marca", theirs: "Kia", mine: "Honda" },
      { label: "Modelo", theirs: "Rio", mine: "Fit" },
    ]);
  });

  it("Mi perfil's, Ajustes's and the estimated date's", () => {
    const me = { name: "Ñora", phone: "8888-1234", roleForm: "" };
    expect(
      compareForms(profileParts(["Dueño", "Dueña"]), me, me, {
        ...me,
        phone: "88881234",
        roleForm: "feminine",
      }).rows,
    ).toEqual([{ label: "Su puesto", theirs: "Nada", mine: "Dueña" }]);
    const shop = {
      name: "Taller Ñ",
      province: "1",
      canton: "103",
      phone: "2222-3333",
      landlineWhatsapp: "",
    };
    expect(
      compareForms(shopParts, shop, { ...shop, phone: "8888-3333" }, shop),
    ).toMatchObject({
      rows: [],
      also: [{ label: "Teléfono", value: "8888-3333" }],
    });
    const none = { date: "", time: "" };
    expect(
      compareForms(
        estimateParts,
        none,
        { date: "2026-12-24", time: "10:00" },
        { date: "2026-12-26", time: "16:30" },
      ).rows,
    ).toEqual([
      {
        label: "Fecha estimada",
        theirs: "24 de diciembre de 2026, 10:00 a. m.",
        mine: "26 de diciembre de 2026, 4:30 p. m.",
      },
    ]);
  });
});
