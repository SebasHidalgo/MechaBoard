import { describe, expect, it } from "vitest";
import {
  conflictHref,
  kmOf,
  kmGrouped,
  kmShown,
  ownerChangeHref,
  ownerReturn,
  receptionFieldErrors,
  receptionVehicleHref,
  resumeHref,
  STEPS,
  stepHref,
  stepOf,
  LAST_STEP,
  nextStep,
  placeOf,
  prevStep,
  receptionHref,
  toggleShortcut,
} from "@/lib/reception";

// The reception flow's shared rules (docs/f2.md, R8; F2-F).

describe("the steps", () => {
  it("are 1 to 6 and 8 so far, on Recibir's one page, shown by their place: step 7 (photos) comes later (F2-H)", () => {
    expect(STEPS.map((s) => [s.n, s.title])).toEqual([
      [1, "Placa"],
      [2, "Cliente"],
      [3, "Qué reporta el cliente"],
      [4, "Kilometraje y combustible"],
      [5, "Daños visibles"],
      [6, "Pertenencias"],
      [8, "Entrega y aceptación"],
    ]);
    expect(LAST_STEP).toBe(8);
    expect(STEPS.map((s) => placeOf(s.n))).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("each keep their own address, resume after the last one saved, and end at receiving", () => {
    expect(stepHref("r", 1)).toBe("/app/recibir?recepcion=r&paso=1");
    expect(resumeHref("r", 1)).toBe("/app/recibir?recepcion=r&paso=2");
    expect(resumeHref("r", 3)).toBe("/app/recibir?recepcion=r&paso=4");
    expect(resumeHref("r", 4)).toBe("/app/recibir?recepcion=r&paso=5");
    expect(resumeHref("r", 5)).toBe("/app/recibir?recepcion=r&paso=6");
    expect(resumeHref("r", 6)).toBe("/app/recibir?recepcion=r&paso=8");
    expect(stepHref("r", 8)).toBe("/app/recibir?recepcion=r&paso=8");
    expect([nextStep(6), prevStep(8), prevStep(2), nextStep(8)]).toEqual([
      8, 6, 1, 8,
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
    expect(stepOf("8")).toBe(8);
    // The summary's old address resumes the draft where it stopped.
    for (const sent of [
      "0",
      "7",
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
      receptionFieldErrors(["noDamage.falta", "qty_child_seat", "otherText"]),
    ).toEqual({
      noDamage: "Marque al menos un daño, o elija «Sin daños visibles».",
      qty_child_seat: "Escriba cuántas, de 1 a 9.",
      otherText: "Lo que deja lleva hasta 200 letras.",
    });
  });
});
