import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";
import {
  differing,
  FIELD_NAMES,
  otherOf,
  sameStep,
  shownValue,
  STEP_FIELDS,
} from "@/lib/step-values";

// F2-F2: what a step holds, compared as saved: the screen never replaces typing, and a conflict shows only what differs.
const empty = {
  broughtByName: "",
  broughtByPhone: "",
  reported: "",
  odometer: "",
  fuel: "",
  damages: "",
};

describe("a step's values", () => {
  it("are the same however the phone, the kilometres and the line breaks were written", () => {
    expect(
      sameStep(
        2,
        { ...empty, broughtByName: " Luis ", broughtByPhone: "8888 1234" },
        { ...empty, broughtByName: "Luis", broughtByPhone: "8888-1234" },
      ),
    ).toBe(true);
    expect(
      sameStep(
        4,
        { ...empty, odometer: "45300" },
        { ...empty, odometer: "45 300" },
      ),
    ).toBe(true);
    expect(
      sameStep(
        3,
        { ...empty, reported: "Frena mal\r\n" },
        { ...empty, reported: "Frena mal" },
      ),
    ).toBe(true);
  });

  it("count only the step's own fields", () => {
    expect(
      sameStep(3, { ...empty, odometer: "1" }, { ...empty, odometer: "2" }),
    ).toBe(true);
    expect(
      differing(4, { ...empty, fuel: "2" }, { ...empty, fuel: "3" }),
    ).toEqual(["fuel"]);
  });

  it("take step 5's marks as one value, the same in any order, none apart from not recorded", () => {
    const hood = '{"zone":"hood","kinds":["dent"],"note":"abajo"}';
    const roof = '{"zone":"roof","kinds":["scratch"]}';
    expect(
      sameStep(
        5,
        { ...empty, damages: `[${hood},${roof}]` },
        { ...empty, damages: ` [${roof}, ${hood}] ` },
      ),
    ).toBe(true);
    expect(
      differing(5, { ...empty, damages: "[]" }, { ...empty, damages: "" }),
    ).toEqual(["damages"]);
    expect(
      differing(
        5,
        { ...empty, damages: `[${hood}]` },
        { ...empty, damages: `[${hood.replace("abajo", "arriba")}]` },
      ),
    ).toEqual(["damages"]);
    expect(shownValue("damages", `[${hood},${roof}]`)).toBe(
      "Capó: golpe (abajo)\nTecho: rayón",
    );
    expect(shownValue("damages", "[]")).toBe("Sin daños visibles");
    expect(shownValue("damages", "")).toBe("Nada");
  });

  it("take step 6's list as one value, the same in any order, none apart from not recorded; its note is its own", () => {
    const tire = '{"item":"spare_tire","qty":2}';
    const own = '{"item":"other","text":"Lentes"}';
    expect(
      sameStep(
        6,
        { ...empty, belongings: `[${tire},${own}]`, belongingsNote: "a\r\nb" },
        {
          ...empty,
          belongings: ` [${own}, ${tire}] `,
          belongingsNote: "a\nb ",
        },
      ),
    ).toBe(true);
    expect(
      differing(
        6,
        { ...empty, belongings: "[]" },
        { ...empty, belongingsNote: "En la cajuela" },
      ),
    ).toEqual(["belongings", "belongingsNote"]);
    expect(
      differing(
        6,
        { ...empty, belongings: `[${tire}]` },
        { ...empty, belongings: `[${tire.replace("2", "3")}]` },
      ),
    ).toEqual(["belongings"]);
    expect(shownValue("belongings", `[${tire},${own}]`)).toBe(
      "Llanta de repuesto (2)\nLentes",
    );
    expect(shownValue("belongings", "[]")).toBe("No deja nada");
    expect(shownValue("belongings", "")).toBe("Nada");
    expect(shownValue("belongingsNote", "")).toBe("Nada");
  });

  it("show what each field holds in words, nothing as «Nada»", () => {
    expect(shownValue("fuel", "2")).toBe("½");
    expect(shownValue("reported", "")).toBe("Nada");
    expect(shownValue("odometer", "45300")).toBe("45 300 km");
  });
});

describe("step 4's «none» choices (F2-H3)", () => {
  it("are fields of the step, compared and shown as marked or not", () => {
    expect(STEP_FIELDS[4]).toEqual([
      "odometer",
      "odometerUnreadable",
      "fuel",
      "fuelUnreadable",
    ]);
    expect(
      differing(4, { odometerUnreadable: "1" }, { odometerUnreadable: "" }),
    ).toEqual(["odometerUnreadable"]);
    expect(shownValue("odometerUnreadable", "1")).toBe("Marcado");
    expect(shownValue("fuelUnreadable", "")).toBe("Nada");
    expect(FIELD_NAMES.fuelUnreadable).toBe("No se puede ver el combustible");
  });
});

describe("step 7's «No se pudieron tomar fotos» (F2-I)", () => {
  it("and its reason are the step's fields, compared and shown in words; the photos are rows, never a field", () => {
    expect(STEP_FIELDS[7]).toEqual(["photosNone", "photosNoneReason"]);
    expect(
      differing(
        7,
        { photosNone: "1", photosNoneReason: "Sin luz." },
        { photosNone: "1", photosNoneReason: "Sin cámara." },
      ),
    ).toEqual(["photosNoneReason"]);
    expect(shownValue("photosNone", "1")).toBe("Marcado");
    expect(shownValue("photosNoneReason", "")).toBe("Nada");
    expect(FIELD_NAMES.photosNone).toBe("No se pudieron tomar fotos");
  });
});

it("names who saved the other version: a tab of one's own, a person, one with no name, and no person at all", () => {
  expect(otherOf({ id: "me", name: "Ana Ñ" }, "me").name).toBe(
    "Otra pestaña suya",
  );
  expect(otherOf({ id: "b", name: "Beto Ñ" }, "me").of).toBe("Beto Ñ");
  expect(otherOf({ id: "b", name: null }, "me").name).toBe("Otra persona");
  // A deploy that took what was typed to the catalog (F2-M).
  expect(otherOf(null, "me")).toEqual({ name: brand.name, of: brand.name });
});
