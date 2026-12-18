import { describe, expect, it } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";
import {
  DAMAGE_KINDS,
  DAMAGE_NOTE_MAX,
  damageError,
  damageFields,
  damagesFrom,
  damagesKey,
  damagesOf,
  damagesShown,
  damagesText,
  DRAWINGS,
  drawingOf,
  isDamageField,
  kindField,
  NO_DAMAGE,
  noteField,
  storedDamages,
  typedDamages,
  zoneLabel,
} from "@/lib/damage";

// Step 5's marks (docs/f2.md, R8; F2-G): the kinds, each drawing's zones, and a form read as the database stores it.

describe("the drawings", () => {
  it("give every vehicle type one", () => {
    expect(
      Object.fromEntries(VEHICLE_TYPES.map((t) => [t, drawingOf(t)])),
    ).toEqual({
      automobile: "car",
      suv: "suv",
      pickup: "pickup",
      motorcycle: "motorcycle",
      van: "van",
      light_truck: "truck",
      heavy_truck: "truck",
      tractor_unit: "tractor",
      microbus: "van",
      midibus: "bus",
      bus: "bus",
      moped: "motorcycle",
      quad: "quad",
      special_equipment: "other",
      other: "other",
    });
  });

  it("name each zone once, every one with its own words", () => {
    const labels = new Map<string, string>();
    for (const [drawing, zones] of Object.entries(DRAWINGS)) {
      expect(new Set(zones).size, drawing).toBe(zones.length);
      expect(zones.length, drawing).toBeLessThanOrEqual(40);
      for (const z of zones) {
        expect(z, drawing).toMatch(/^[a-z]+(_[a-z]+)*$/);
        expect(zoneLabel(z), z).not.toBe(z);
        labels.set(z, zoneLabel(z));
      }
    }
    expect(new Set(labels.values()).size).toBe(labels.size);
    expect(zoneLabel("left_front_door")).toBe("Puerta delantera izquierda");
    expect(zoneLabel("right_mirror")).toBe("Espejo derecho");
  });

  it("offer docs/f2.md's kinds", () => {
    expect(DAMAGE_KINDS.map((k) => [k.id, k.label])).toEqual([
      ["scratch", "Rayón"],
      ["dent", "Golpe"],
      ["broken", "Quebrado"],
      ["other", "Otro"],
    ]);
  });
});

describe("a step's form", () => {
  const form = (fields: Record<string, string>) => damagesOf(fields, "car");

  it("is required (R8): nothing marked, and no «Sin daños visibles», is refused at that choice", () => {
    const missing = { codes: ["noDamage.falta"] };
    expect(form({})).toEqual(missing);
    expect(
      form({ [kindField("hood")]: "", [noteField("hood")]: "  " }),
    ).toEqual(missing);
    expect(damageError("noDamage.falta")).toEqual([
      NO_DAMAGE,
      "Marque al menos un daño, o marque «Sin daños visibles».",
    ]);
  });

  it("is «Sin daños visibles» as an empty list", () => {
    expect(form({ [NO_DAMAGE]: "1" })).toEqual({ damages: [] });
  });

  it("reads each mark in the drawing's order, its note trimmed", () => {
    expect(
      form({
        [kindField("left_front_door")]: "dent",
        [noteField("left_front_door")]: "  abajo, cerca de la manija \r\n",
        [kindField("hood")]: "scratch",
        [noteField("hood")]: "",
      }),
    ).toEqual({
      damages: [
        { zone: "hood", kind: "scratch" },
        {
          zone: "left_front_door",
          kind: "dent",
          note: "abajo, cerca de la manija",
        },
      ],
    });
  });

  it("ignores a zone the drawing lacks", () => {
    expect(form({ [kindField("bed")]: "dent" })).toEqual({
      codes: ["noDamage.falta"],
    });
    expect(damagesOf({ [kindField("bed")]: "dent" }, "pickup")).toEqual({
      damages: [{ zone: "bed", kind: "dent" }],
    });
  });

  it("refuses, at its field, a kind that is none, a note too long or without its kind, and marks with «Sin daños visibles»", () => {
    expect(form({ [kindField("hood")]: "burnt" })).toEqual({
      codes: ["kind_hood"],
    });
    expect(
      form({
        [kindField("hood")]: "dent",
        [noteField("hood")]: "x".repeat(DAMAGE_NOTE_MAX + 1),
        [noteField("roof")]: "hundido",
      }),
    ).toEqual({ codes: ["note_hood", "kind_roof.falta"] });
    expect(
      form({
        [kindField("hood")]: "dent",
        [noteField("hood")]: "ñ".repeat(DAMAGE_NOTE_MAX),
      }),
    ).toMatchObject({ damages: [{ zone: "hood" }] });
    expect(form({ [NO_DAMAGE]: "1", [kindField("hood")]: "dent" })).toEqual({
      codes: ["noDamage.ambos"],
    });
  });

  it("says each code at its field, and none for another step's", () => {
    expect(damageError("kind_left_front_door.falta")).toEqual([
      "kind_left_front_door",
      expect.stringContaining("borre la nota"),
    ]);
    expect(damageError("note_hood")?.[0]).toBe("note_hood");
    expect(damageError("kind_hood")?.[0]).toBe("kind_hood");
    expect(damageError("noDamage.ambos")?.[0]).toBe("noDamage");
    for (const other of ["odometer", "fuel", "noDamage", "note_hood.falta"])
      expect(damageError(other), other).toBeNull();
  });

  it("as typed, on any drawing, keeps what would pass and leaves out the rest", () => {
    expect(typedDamages({})).toBeNull();
    expect(typedDamages({ [NO_DAMAGE]: "1" })).toEqual([]);
    expect(
      typedDamages({
        [kindField("bed")]: "dent",
        [noteField("bed")]: " y ".padEnd(DAMAGE_NOTE_MAX + 9, "x"),
        [kindField("hood")]: "burnt",
        [noteField("roof")]: "sin tipo",
        [NO_DAMAGE]: "1",
        "kind_<b>": "dent",
      }),
    ).toEqual([
      { zone: "bed", kind: "dent", note: "y ".padEnd(DAMAGE_NOTE_MAX, "x") },
    ]);
    const letters = [..."abcdefgh"];
    const many = Object.fromEntries(
      letters.flatMap((x) => letters.map((y) => [`kind_${x}${y}`, "dent"])),
    );
    expect(typedDamages(many)).toHaveLength(40);
  });
});

describe("the marks as text", () => {
  const marks = [
    { zone: "hood", kind: "scratch" as const },
    { zone: "left_front_door", kind: "dent" as const, note: "abajo" },
  ];

  it("go to a step's value and back", () => {
    expect(damagesText(null)).toBe("");
    expect(damagesText([])).toBe("[]");
    expect(damagesFrom(damagesText(marks))).toEqual(marks);
    expect(damagesFrom("")).toBeNull();
    expect(damagesFrom("[]")).toEqual([]);
  });

  it("go to the step's fields and back", () => {
    expect(damageFields(null)).toEqual({});
    expect(damageFields([])).toEqual({ [NO_DAMAGE]: "1" });
    expect(damageFields(marks)).toEqual({
      kind_hood: "scratch",
      note_hood: "",
      kind_left_front_door: "dent",
      note_left_front_door: "abajo",
    });
    for (const d of [null, [], marks])
      expect(typedDamages(damageFields(d))).toEqual(d);
    expect(Object.keys(damageFields(marks)).every(isDamageField)).toBe(true);
    expect(isDamageField(NO_DAMAGE)).toBe(true);
    expect(isDamageField("reported")).toBe(false);
  });

  it("compare whatever the order of their marks", () => {
    const back = damagesText([...marks].reverse());
    expect(damagesKey(back)).toBe(damagesKey(damagesText(marks)));
    expect(damagesKey("")).toBe("");
    expect(damagesKey("[]")).not.toBe(damagesKey(""));
    expect(damagesKey(damagesText([marks[0]]))).not.toBe(damagesKey(back));
  });

  it("read anything else as not recorded", () => {
    for (const bad of ["{", '"x"', '[{"zone":1}]', '[{"zone":"hood"}]'])
      expect(damagesFrom(bad), bad).toBeNull();
  });

  it("say each mark on its line, as a person reads it", () => {
    expect(damagesShown(null)).toBe("");
    expect(damagesShown([])).toBe("Sin daños visibles");
    expect(damagesShown(marks)).toBe(
      "Capó: rayón\nPuerta delantera izquierda: golpe (abajo)",
    );
  });
});

describe("what the database stored", () => {
  it("comes back in the drawing's order, without what the drawing lacks", () => {
    const stored = [
      { zone: "left_front_door", kind: "dent", note: "abajo" },
      { zone: "bed", kind: "broken" },
      { zone: "hood", kind: "scratch" },
    ];
    expect(storedDamages(stored, "car")).toEqual([
      { zone: "hood", kind: "scratch" },
      { zone: "left_front_door", kind: "dent", note: "abajo" },
    ]);
    expect(storedDamages([], "car")).toEqual([]);
    expect(storedDamages(null, "car")).toBeNull();
    // Marks none of which is on the drawing are not «Sin daños visibles»: nothing is recorded for it.
    expect(
      storedDamages([{ zone: "trunk", kind: "dent" }], "pickup"),
    ).toBeNull();
  });
});
