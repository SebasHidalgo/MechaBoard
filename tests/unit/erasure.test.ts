import { describe, expect, it } from "vitest";
import { sameName } from "@/lib/customers";
import { erasureLines, erasureStays } from "@/lib/erasure";

// What the page to erase a customer says before (docs/f2.md, R16, F2-K).

const none = {
  vehicles: 0,
  drafts: 0,
  links: 0,
  waiting: 0,
  received: 0,
  kept: 0,
  keptUntil: null,
};
// 11 p.m. of May 3 in Costa Rica: the day said is Costa Rica's.
const until = new Date("2027-05-04T05:00:00Z");

describe("what erasing a customer takes and leaves", () => {
  it("a customer with nothing else: their data goes, and nothing is kept apart", () => {
    const said = erasureLines(none);
    expect(said.goes).toEqual([
      "Su nombre, teléfono, correo, identificación, persona de contacto y notas.",
    ]);
    expect(said.kept).toEqual([]);
    expect(said.stays).toEqual([
      "En su lugar, un «Cliente borrado» sin ningún dato.",
      "En Equipo, el Historial guarda que usted lo borró y cuándo, sin ningún dato del cliente.",
    ]);
    expect(erasureStays(none)).toBe("No tiene recepciones.");
  });

  it("receptions of both ages: what goes now, who sees the rest and until when, and how they are found", () => {
    const c = {
      vehicles: 2,
      drafts: 1,
      links: 1,
      waiting: 1,
      received: 4,
      kept: 3,
      keptUntil: until,
    };
    const { goes, kept, stays } = erasureLines(c);
    expect(goes).toEqual(
      expect.arrayContaining([
        "Quién trajo el vehículo en cada recepción.",
        "1 recepción en curso, que se descarta con sus fotos.",
        "Lo que reportó, las notas y las fotos de 1 recepción de hace más de 12 meses.",
        "Quién se llevó el vehículo y los motivos de su orden.",
      ]),
    );
    expect(kept).toEqual([
      "Lo que reportó, las notas, quién aceptó, su correo y las fotos de 3 recepciones.",
      "Quién se llevó el vehículo y los motivos de sus órdenes de trabajo.",
      "Solo lo ven el Dueño y Administración.",
      "Cada una se borra 12 meses después de recibida; la última, el 3 de mayo de 2027.",
    ]);
    expect(stays.join(" ")).toContain(
      "Sus 2 vehículos y 4 recepciones, como «Cliente borrado»",
    );
    expect(stays).toContain(
      "Se encuentran por la placa, y cada recepción por su número en el historial del vehículo.",
    );
    expect(stays).toContain(
      "1 recepción espera que el cliente acepte: ya no se podrá aceptar.",
    );
    // The link ends; its record is not deleted, so it is never said to go.
    expect(goes.join(" ")).not.toContain("enlace");
    expect(stays).toContain("El enlace que se le envió deja de abrir.");
    expect(erasureStays(c)).toBe(
      "Sus recepciones quedan sin nombre; su respaldo lo ven solo el Dueño y Administración, hasta el 3 de mayo de 2027.",
    );
  });

  it("receptions of a vehicle that passed to someone else are said with no vehicle", () => {
    const { stays } = erasureLines({ ...none, received: 1 });
    expect(stays[0]).toMatch(/^1 recepción, como «Cliente borrado»/);
    expect(stays.join(" ")).not.toContain("enlace");
    expect(erasureLines({ ...none, received: 2, links: 2 }).stays).toContain(
      "Los 2 enlaces que se le enviaron dejan de abrir.",
    );
  });
});

describe("the name typed to confirm", () => {
  it("counts no accent, capital or extra space, and never an empty one or another", () => {
    for (const typed of ["Begoña Núñez", " begoña  nuñez ", "BEGOÑA NÚÑEZ"])
      expect(sameName(typed, "Begoña Núñez"), typed).toBe(true);
    for (const typed of ["", " ", "Begoña", "Begona Nunez", "Begoña Núñez R"])
      expect(sameName(typed, "Begoña Núñez"), typed).toBe(false);
    expect(sameName("", "")).toBe(false);
  });
});
