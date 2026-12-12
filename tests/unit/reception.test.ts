import { describe, expect, it } from "vitest";
import {
  kmOf,
  kmGrouped,
  kmShown,
  ownerReturn,
  receptionFieldErrors,
  resumeHref,
  STEPS,
  stepHref,
  toggleShortcut,
} from "@/lib/reception";

// The reception flow's shared rules (docs/f2.md, R8; F2-F).

describe("the steps", () => {
  it("are 1 to 4 so far, each with its own page", () => {
    expect(STEPS.map((s) => [s.n, s.slug])).toEqual([
      [1, "vehiculo"],
      [2, "cliente"],
      [3, "reporte"],
      [4, "kilometraje"],
    ]);
  });

  it("resume after the last one saved, and end at the draft's summary", () => {
    expect(resumeHref("r", 1)).toBe("/app/recibir/r/cliente");
    expect(resumeHref("r", 3)).toBe("/app/recibir/r/kilometraje");
    expect(resumeHref("r", 4)).toBe("/app/recibir/r");
    expect(stepHref("r", 1)).toBe("/app/recibir/r/vehiculo");
  });

  it("take «Cambiar dueño» back to step 2 only: never another address", () => {
    const id = "0b9c6a3e-5f1d-4c2b-8a7e-2d4f6b8c0e1a";
    expect(ownerReturn(`/app/recibir/${id}/cliente`)).toBe(
      `/app/recibir/${id}/cliente`,
    );
    for (const sent of [
      `/app/recibir/${id}/kilometraje`,
      `https://example.com/app/recibir/${id}/cliente`,
      `//example.com/app/recibir/${id}/cliente`,
      `/app/recibir/${id}/cliente?x=1`,
      "/app/recibir/nuevo/cliente",
      undefined,
      ["/app/recibir"],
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
  });
});
