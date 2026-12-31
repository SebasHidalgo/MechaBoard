import { describe, expect, it } from "vitest";
import {
  conflictHref,
  EARLIER,
  ERASED_OWNER,
  kmOf,
  kmGrouped,
  kmShown,
  missingOf,
  noLongerSo,
  ownerChangeHref,
  ownerReturn,
  receptionFieldErrors,
  receptionVehicleHref,
  resumeHref,
  STEP_PROBLEM,
  STEPS,
  stepHref,
  stepOf,
  LAST_STEP,
  nextStep,
  placeOf,
  prevStep,
  readingShown,
  receptionHref,
  stopOf,
  toggleShortcut,
} from "@/lib/reception";

// The reception flow's shared rules (docs/f2.md, R8; F2-F).

describe("the steps", () => {
  it("are all eight, on Recibir's one page, shown by their place: step 7 is the photos (F2-I)", () => {
    expect(STEPS.map((s) => [s.n, s.title])).toEqual([
      [1, "Placa"],
      [2, "Cliente"],
      [3, "Qué reporta el cliente"],
      [4, "Kilometraje y combustible"],
      [5, "Daños visibles"],
      [6, "Pertenencias"],
      [7, "Fotos"],
      [8, "Revisión y aceptación"],
    ]);
    expect(LAST_STEP).toBe(8);
    expect(STEPS.map((s) => placeOf(s.n))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("each keep their own address, resume after the last one saved, and end at receiving", () => {
    expect(stepHref("r", 1)).toBe("/app/recibir?recepcion=r&paso=1");
    expect(resumeHref("r", 1)).toBe("/app/recibir?recepcion=r&paso=2");
    expect(resumeHref("r", 3)).toBe("/app/recibir?recepcion=r&paso=4");
    expect(resumeHref("r", 4)).toBe("/app/recibir?recepcion=r&paso=5");
    expect(resumeHref("r", 5)).toBe("/app/recibir?recepcion=r&paso=6");
    expect(resumeHref("r", 6)).toBe("/app/recibir?recepcion=r&paso=7");
    expect(resumeHref("r", 7)).toBe("/app/recibir?recepcion=r&paso=8");
    expect(stepHref("r", 8)).toBe("/app/recibir?recepcion=r&paso=8");
    expect([nextStep(6), prevStep(8), prevStep(2), nextStep(8)]).toEqual([
      7, 7, 1, 8,
    ]);
    // Received, it has its own page.
    expect(receptionHref("r")).toBe("/app/recepciones/r");
    expect(conflictHref("r", 3)).toBe(
      "/app/recibir?recepcion=r&paso=3&conflicto=1",
    );
  });

  it("read a step from the address, and nothing else", () => {
    expect(stepOf("1")).toBe(1);
    expect(stepOf("6")).toBe(6);
    expect(stepOf("7")).toBe(7);
    expect(stepOf("8")).toBe(8);
    // The summary's old address resumes the draft where it stopped.
    for (const sent of [
      "0",
      "9",
      "resumen",
      "2.0",
      " 2",
      "cliente",
      "",
      undefined,
      ["2"],
    ])
      expect(stepOf(sent)).toBeNull();
  });

  it("add an unknown plate's vehicle in step 1, its owner and its search kept", () => {
    expect(receptionVehicleHref("ABC123", null)).toBe(
      "/app/recibir?placa=ABC123&agregar=1",
    );
    expect(receptionVehicleHref("ABC123", "c", { nuevo: "1" })).toBe(
      "/app/recibir?placa=ABC123&agregar=1&cliente=c&nuevo=1",
    );
  });

  it("change the owner in step 2 itself, or on the vehicle's own page", () => {
    const back = stepHref("r", 2);
    expect(ownerChangeHref("v", back)).toBe(`${back}&cambiar=1`);
    expect(ownerChangeHref("v", back, { dueno: "d", aviso: "x" })).toBe(
      `${back}&cambiar=1&dueno=d&aviso=x`,
    );
    expect(ownerChangeHref("v", null)).toBe("/app/vehiculos/v/dueno");
    expect(ownerChangeHref("v", null, { nuevo: "1" })).toBe(
      "/app/vehiculos/v/dueno?nuevo=1",
    );
  });

  it("take «Cambiar dueño» back to step 2 only: never another address", () => {
    const id = "0b9c6a3e-5f1d-4c2b-8a7e-2d4f6b8c0e1a";
    const step2 = `/app/recibir?recepcion=${id}&paso=2`;
    expect(ownerReturn(step2)).toBe(step2);
    for (const sent of [
      `/app/recibir?recepcion=${id}&paso=4`,
      `/app/recibir?paso=2&recepcion=${id}`,
      `https://example.com${step2}`,
      `//example.com${step2}`,
      `${step2}&x=1`,
      `/app/recibir/${id}/cliente`,
      "/app/recibir?recepcion=nuevo&paso=2",
      undefined,
      [step2],
    ])
      expect(ownerReturn(sent)).toBeNull();
  });
});

describe("a mileage", () => {
  it("reads the number however it was grouped, with or without «km»", () => {
    expect(kmOf("45 300")).toBe(45_300);
    expect(kmOf("45.300 km")).toBe(45_300);
    expect(kmOf("1,234,567")).toBe(1_234_567);
    expect(kmOf("0")).toBe(0);
    expect(kmOf("  ")).toBeNull();
  });

  it("is no number with anything else in it", () => {
    for (const typed of ["-5", "4a5", "45 300 millas", "1e5"])
      expect(kmOf(typed)).toBeNaN();
  });

  it("shows its digits grouped, then «km»", () => {
    expect(kmShown(45_300)).toBe("45 300 km");
    expect(kmShown(1_234_567)).toBe("1 234 567 km");
    expect(kmShown(980)).toBe("980 km");
    expect(kmGrouped(45_300)).toBe("45 300");
  });
});

describe("a shortcut of what the customer reports", () => {
  it("adds its sentence, and takes it out on a second tap", () => {
    expect(toggleShortcut("", "Frenos")).toBe("Frenos.");
    expect(toggleShortcut("Chilla al frenar.", "Ruido")).toBe(
      "Chilla al frenar. Ruido.",
    );
    expect(toggleShortcut("Frenos. Chilla al frenar.", "Frenos")).toBe(
      "Chilla al frenar.",
    );
  });
});

describe("its refusals", () => {
  it("say each at its field, the first code of a field winning", () => {
    expect(
      receptionFieldErrors(["broughtByName.falta", "broughtByName", "fuel"]),
    ).toEqual({
      broughtByName:
        "Escriba el nombre de quien lo trae: el teléfono va con un nombre.",
      fuel: "Elija cuánto combustible tiene.",
    });
    expect(receptionFieldErrors(["recepcion.cambio"])).toEqual({});
    // Each step's own codes, by its own words.
    expect(
      receptionFieldErrors(["kind_hood.falta", "qty_child_seat", "otherText"]),
    ).toEqual({
      kind_hood: "Capó: elija qué daño tiene, o borre la nota.",
      qty_child_seat: "Escriba cuántas, de 1 a 9.",
      otherText: "Lo que deja lleva hasta 200 letras.",
    });
  });

  it("say what a required step lacks, and what its «none» choice excludes (F2-H3): step 4's at its two readings", () => {
    expect(
      receptionFieldErrors(["reported", "odometer.falta", "fuel.falta"]),
    ).toEqual({
      reported: "Lo que reporta el cliente lleva hasta 2000 letras.",
      odometer:
        "Escriba el kilometraje, o marque «No se puede leer el kilometraje».",
      fuel: "Elija cuánto combustible tiene, o marque «No se puede ver el combustible».",
    });
    expect(
      receptionFieldErrors([
        "odometerUnreadable.ambos",
        "fuelUnreadable.ambos",
      ]),
    ).toEqual({
      odometerUnreadable:
        "Hay un kilometraje escrito. Bórrelo, o desmarque «No se puede leer el kilometraje».",
      fuelUnreadable:
        "Hay un nivel elegido. Quítelo, o desmarque «No se puede ver el combustible».",
    });
  });

  it("say a rule about a whole step as the step's, never at a field: steps 3, 5, 6 and 7 (F2-I2)", () => {
    const step = (code: string) => receptionFieldErrors([code]);
    expect(step("reported.falta")).toEqual({
      [STEP_PROBLEM]:
        "Anote qué reporta el cliente: es la razón por la que trae el vehículo.",
    });
    expect(step("noDamage.falta")).toEqual({
      [STEP_PROBLEM]: "Marque al menos un daño, o marque «Sin daños visibles».",
    });
    expect(step("noDamage.ambos")).toEqual({
      [STEP_PROBLEM]:
        "Hay daños marcados. Quítelos, o desmarque «Sin daños visibles».",
    });
    expect(step("nothingLeft.falta")).toEqual({
      [STEP_PROBLEM]:
        "Marque al menos una pertenencia, o marque «No deja nada».",
    });
    expect(step("nothingLeft.ambos")).toEqual({
      [STEP_PROBLEM]:
        "Hay pertenencias marcadas. Quítelas, o desmarque «No deja nada».",
    });
    expect(step("photos")).toEqual({
      [STEP_PROBLEM]:
        "Tome las cinco fotos, o marque «No se pudieron tomar fotos» y diga por qué.",
    });
    expect(step("photosNone.ambos")).toEqual({
      [STEP_PROBLEM]:
        "Hay fotos tomadas. Quítelas, o desmarque «No se pudieron tomar fotos».",
    });
    // A field's own problem on the same step stays at its field.
    expect(
      receptionFieldErrors(["photosNoneReason.falta", "otherText.falta"]),
    ).toEqual({
      photosNoneReason: "Diga por qué no se pudieron tomar las fotos.",
      otherText: "Escriba qué más deja, o quite «Otro».",
    });
  });
});

describe("a reading", () => {
  const none = {
    odometerKm: null,
    odometerUnreadable: false,
    fuel: null,
    fuelUnreadable: false,
  };
  it("says the mileage and the fuel, or that they could not be read or seen", () => {
    expect(readingShown({ ...none, odometerKm: 45_300, fuel: 2 })).toBe(
      "45 300 km · Combustible: ½",
    );
    expect(
      readingShown({ ...none, odometerUnreadable: true, fuelUnreadable: true }),
    ).toBe("Kilometraje: no se pudo leer · Combustible: no se pudo ver");
    expect(readingShown({ ...none, fuel: 0 })).toBe("Combustible: Vacío");
    expect(readingShown(none)).toBe("");
  });
});

describe("a draft's steps left incomplete (R8, F2-H3)", () => {
  const done = {
    step: 6,
    reported: "Frenos.",
    odometerKm: 45_300,
    odometerUnreadable: false,
    fuel: null,
    fuelUnreadable: true,
    damages: [],
    belongings: [],
    guided: 0,
    photosNoneReason: null,
  };
  it("are none once each required step holds something or its «none»", () => {
    expect(missingOf(done)).toEqual([]);
    expect(missingOf({ ...done, step: 7, guided: 5 })).toEqual([]);
    expect(
      missingOf({ ...done, step: 7, photosNoneReason: "Sin batería." }),
    ).toEqual([]);
  });
  it("stop a later step at the first of them, in the refusal's own words, and an erased owner before any (DANOS4)", () => {
    const d = { ...done, owner: { erased: false } };
    expect(stopOf(d, 6)).toBeNull();
    const left = { ...d, reported: null, damages: null };
    expect(stopOf(left, 3)).toBeNull();
    expect(stopOf(left, 4)).toBe(EARLIER[3].said);
    expect(stopOf({ ...left, reported: "Frenos." }, 6)).toBe(EARLIER[5].said);
    expect(stopOf({ ...left, owner: { erased: true } }, 6)).toBe(ERASED_OWNER);
    expect(stopOf({ ...d, step: 1 }, 3)).toBe(EARLIER[2].said);
  });
  it("say their refusal only while it is so; any other refusal is said whatever stops the step (DANOS4)", () => {
    for (const said of [ERASED_OWNER, EARLIER[2].said, EARLIER[7].said]) {
      expect(noLongerSo(said, said)).toBe(false);
      expect(noLongerSo(said, null)).toBe(true);
      expect(noLongerSo(said, EARLIER[4].said)).toBe(true);
    }
    expect(noLongerSo("No hay conexión.", null)).toBe(false);
  });
  it("name step 7 passed without its five photos and without «none» (F2-I)", () => {
    expect(missingOf({ ...done, step: 7, guided: 4 })).toEqual([
      { n: 7, what: "las fotos" },
    ]);
  });
  it("name each step saved without its answer, and what it lacks", () => {
    expect(
      missingOf({
        ...done,
        reported: null,
        odometerKm: null,
        fuelUnreadable: false,
        belongings: null,
      }),
    ).toEqual([
      { n: 3, what: "lo que reporta el cliente" },
      { n: 4, what: "el kilometraje y el combustible" },
      { n: 6, what: "las pertenencias" },
    ]);
    expect(missingOf({ ...done, odometerKm: null })).toEqual([
      { n: 4, what: "el kilometraje" },
    ]);
    expect(missingOf({ ...done, fuelUnreadable: false })).toEqual([
      { n: 4, what: "el combustible" },
    ]);
  });
  it("leave out the steps not reached yet: those come in their turn", () => {
    expect(
      missingOf({ ...done, step: 3, odometerKm: null, belongings: null }),
    ).toEqual([]);
  });
});
