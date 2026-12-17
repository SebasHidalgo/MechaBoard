import { describe, expect, it } from "vitest";
import {
  acceptanceErrors,
  hourKept,
  hourShown,
  promiseOf,
  promisedShown,
  receptionNumber,
  REVIEW_AGAIN,
  reviewChange,
  TERMS_VERSION,
  termsText,
} from "@/lib/acceptance";

// Step 8 (docs/f2.md, R8, R14; F2-H): the promise in Costa Rica's hours, the acceptance's text by version, the number.

// 2:30 p. m. in Costa Rica (UTC-6), on Tuesday, December 15, 2026.
const NOW = new Date("2026-12-15T20:30:00Z");
const at = (iso: string) => new Date(iso).toISOString();
const ok = (form: Record<string, string>) => {
  const r = promiseOf(form, NOW);
  if ("codes" in r) throw new Error(r.codes.join());
  return r.at.toISOString();
};

describe("the box (F2-H2)", () => {
  const value = (...parts: string[]) => parts.join(".");
  const was = value("a1", "v1", "c1", "t1");

  it("names what changed since the page showed it, the notes first", () => {
    expect(reviewChange(was, was)).toBeNull();
    expect(reviewChange(was, value("a1", "v1", "c1", "t2"))).toBe("texto");
    expect(reviewChange(was, value("a1", "v1", "c2", "t1"))).toBe("cliente");
    expect(reviewChange(was, value("a1", "v2", "c1", "t1"))).toBe("vehiculo");
    expect(reviewChange(was, value("a2", "v2", "c2", "t2"))).toBe("anotado");
    // A value from no page: nothing of it was reviewed.
    expect(reviewChange("x", was)).toBe("anotado");
  });

  it("says each cause in its own words, at the box", () => {
    expect(REVIEW_AGAIN).toEqual({
      anotado:
        "Cambiaron lo anotado mientras usted lo tenía abierto: revíselo con el cliente y marque de nuevo.",
      vehiculo:
        "Cambiaron los datos del vehículo mientras usted lo tenía abierto: revíselos con el cliente y marque de nuevo.",
      cliente:
        "Cambiaron los datos del cliente mientras usted lo tenía abierto: revíselos con el cliente y marque de nuevo.",
      texto:
        "Cambió el texto de aceptación del taller (su nombre o su teléfono) mientras usted lo tenía abierto: léalo con el cliente y marque de nuevo.",
    });
    for (const cause of Object.keys(
      REVIEW_AGAIN,
    ) as (keyof typeof REVIEW_AGAIN)[])
      expect(acceptanceErrors([`agreed.${cause}`])).toEqual({
        agreed: REVIEW_AGAIN[cause],
      });
  });
});

describe("the promise", () => {
  it("«Hoy» and «Mañana» are Costa Rica's days, at the hour chosen", () => {
    expect(ok({ day: "hoy", time: "16:00" })).toBe(at("2026-12-15T22:00:00Z"));
    expect(ok({ day: "manana", time: "10:00" })).toBe(
      at("2026-12-16T16:00:00Z"),
    );
  });

  it("«Hoy» late in the evening is still Costa Rica's day, not UTC's", () => {
    const late = new Date("2026-12-16T03:00:00Z");
    const r = promiseOf({ day: "manana", time: "10:00" }, late);
    expect("at" in r && r.at.toISOString()).toBe(at("2026-12-16T16:00:00Z"));
  });

  it("a chosen date and another hour", () => {
    expect(
      ok({
        day: "fecha",
        date: "2026-12-18",
        time: "otra",
        otherTime: "07:45",
      }),
    ).toBe(at("2026-12-18T13:45:00Z"));
  });

  it("says what is missing or wrong, at its field", () => {
    const codes = (form: Record<string, string>) => {
      const r = promiseOf(form, NOW);
      return "codes" in r ? r.codes : [];
    };
    expect(codes({})).toEqual(["day", "time"]);
    expect(codes({ day: "otro", time: "16:00" })).toEqual(["day"]);
    expect(codes({ day: "fecha", time: "16:00" })).toEqual(["date"]);
    expect(codes({ day: "fecha", date: "2026-02-30", time: "16:00" })).toEqual([
      "date",
    ]);
    expect(codes({ day: "fecha", date: "2026-12-14", time: "16:00" })).toEqual([
      "date.pasada",
    ]);
    expect(codes({ day: "fecha", date: "2027-12-16", time: "16:00" })).toEqual([
      "date.lejos",
    ]);
    expect(codes({ day: "hoy", time: "otra" })).toEqual(["otherTime"]);
    expect(codes({ day: "hoy", time: "otra", otherTime: "25:00" })).toEqual([
      "otherTime",
    ]);
    expect(codes({ day: "hoy", time: "10:00" })).toEqual(["time.pasada"]);
    expect(codes({ day: "hoy", time: "9:00" })).toEqual(["time"]);
  });

  it("each code has its words at its field", () => {
    expect(
      acceptanceErrors(["day", "date.pasada", "time.pasada", "agreed"]),
    ).toEqual({
      day: "Elija para cuándo se lo promete.",
      date: "Esa fecha ya pasó.",
      time: "Esa hora ya pasó: elija una más tarde.",
      agreed: "Marque que el cliente revisó y está de acuerdo.",
    });
    expect(acceptanceErrors(["acceptedBy", "otherTime"])).toEqual({
      acceptedBy: "Escriba el nombre de quien acepta.",
      otherTime: "Escriba la hora.",
    });
  });

  it("shows as Costa Rica reads it: today, tomorrow, or the date, and the hour as the chips say it", () => {
    expect(promisedShown(new Date("2026-12-15T22:00:00Z"), NOW)).toBe(
      "Hoy, 4:00 p. m.",
    );
    expect(promisedShown(new Date("2026-12-16T18:00:00Z"), NOW)).toBe(
      "Mañana, 12:00 m. d.",
    );
    expect(promisedShown(new Date("2026-12-18T13:45:00Z"), NOW)).toBe(
      "viernes 18 de diciembre, 7:45 a. m.",
    );
    expect(hourShown("17:30")).toBe("5:30 p. m.");
    expect(hourShown("00:15")).toBe("12:15 a. m.");
    expect(hourShown("12:30")).toBe("12:30 p. m.");
  });
});

describe("an hour on one line", () => {
  it("joins «a. m.» and «p. m.» to the hour with no-break spaces, whatever spaces the runtime printed", () => {
    const kept = "16 de diciembre de 2026, 3:06\u00a0a.\u00a0m.";
    for (const printed of [
      "16 de diciembre de 2026, 3:06 a. m.",
      "16 de diciembre de 2026, 3:06\u00a0a. m.",
      "16 de diciembre de 2026, 3:06 a.\u00a0m.",
      "16 de diciembre de 2026, 3:06\u202fa.\u202fm.",
      "16 de diciembre de 2026, 3:06a.m.",
    ])
      expect(hourKept(printed), JSON.stringify(printed)).toBe(kept);
    expect(hourKept("1 de enero a las 4:15 p. m.")).toBe(
      "1 de enero a las 4:15\u00a0p.\u00a0m.",
    );
  });
});

describe("the acceptance's text", () => {
  // A version once used never changes: the receptions that name it keep meaning what was shown (R14).
  it("version 1.0 says what was reviewed and how the shop keeps the data, with the shop's name and phone", () => {
    expect(TERMS_VERSION).toBe("1.0");
    expect(
      termsText("1.0", { name: "Taller Ñ Central", phone: "2222-3333" }),
    ).toBe(
      "El cliente revisó con Taller Ñ Central lo anotado en esta recepción (el estado del vehículo, lo que reporta y lo que deja dentro) y está de acuerdo. Taller Ñ Central usa sus datos y los del vehículo solo para atenderlo, y los guarda en servidores en los Estados Unidos. El cliente puede pedirle verlos, corregirlos o borrarlos al 2222-3333.",
    );
  });
});

describe("the number", () => {
  it("reads R-0142, longer past 9999", () => {
    expect(receptionNumber(142)).toBe("R-0142");
    expect(receptionNumber(12345)).toBe("R-12345");
  });
});
