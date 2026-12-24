import { describe, expect, it } from "vitest";
import {
  acceptanceErrors,
  hourKept,
  estimateOf,
  estimateShown,
  waitShown,
  estimateProblem,
  lastEstimateDay,
  receptionNumber,
  REVIEW_AGAIN,
  reviewChange,
  TERMS_VERSION,
  termsText,
} from "@/lib/acceptance";

// Step 8 and the estimated date (docs/f2.md, R8, R14; F2-H, F2-J3): the date in Costa Rica's hours, the acceptance's text by version, the number.

// 2:30 p. m. in Costa Rica (UTC-6), on Tuesday, December 15, 2026.
const NOW = new Date("2026-12-15T20:30:00Z");
const at = (iso: string) => new Date(iso).toISOString();
const ok = (form: Record<string, string>) => {
  const r = estimateOf(form, NOW);
  if ("codes" in r) throw new Error(r.codes.join());
  return r.at.toISOString();
};

describe("the box (F2-H2)", () => {
  const value = (...parts: string[]) => parts.join(".");
  const was = value("a1", "f1", "v1", "c1", "t1");

  it("names what changed since the page showed it, the notes first, then the photos (F2-I)", () => {
    expect(reviewChange(was, was)).toBeNull();
    expect(reviewChange(was, value("a1", "f1", "v1", "c1", "t2"))).toBe(
      "texto",
    );
    expect(reviewChange(was, value("a1", "f1", "v1", "c2", "t1"))).toBe(
      "cliente",
    );
    expect(reviewChange(was, value("a1", "f1", "v2", "c1", "t1"))).toBe(
      "vehiculo",
    );
    expect(reviewChange(was, value("a1", "f2", "v2", "c1", "t1"))).toBe(
      "fotos",
    );
    expect(reviewChange(was, value("a2", "f2", "v2", "c2", "t2"))).toBe(
      "anotado",
    );
    // A value from no page: nothing of it was reviewed.
    expect(reviewChange("x", was)).toBe("anotado");
  });

  it("says each cause in its own words, at the box", () => {
    expect(REVIEW_AGAIN).toEqual({
      anotado:
        "Cambiaron lo anotado mientras usted lo tenía abierto: revíselo con el cliente y marque de nuevo.",
      fotos:
        "Cambiaron las fotos mientras usted lo tenía abierto: revíselas con el cliente y marque de nuevo.",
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

describe("the estimated date (F2-H2's pickers, F2-J3)", () => {
  it("is Costa Rica's day at the hour chosen", () => {
    expect(ok({ date: "2026-12-15", time: "16:00" })).toBe(
      at("2026-12-15T22:00:00Z"),
    );
    expect(ok({ date: "2026-12-18", time: "07:45" })).toBe(
      at("2026-12-18T13:45:00Z"),
    );
  });

  it("its year counts from the receipt's day in Costa Rica: the last day is the one before it, as the date page's calendar ends, on February 29 and after 6 p. m. too (F2-J4)", () => {
    const r = (received: string, date: string) => {
      const p = estimateOf({ date, time: "08:00" }, NOW, new Date(received));
      return "codes" in p ? p.codes : p.at.toISOString();
    };
    expect(lastEstimateDay(new Date("2026-03-01T15:00:00Z"))).toBe(
      "2027-02-28",
    );
    expect(r("2026-03-01T15:00:00Z", "2027-02-28")).toBe(
      at("2027-02-28T14:00:00Z"),
    );
    expect(r("2026-03-01T15:00:00Z", "2027-03-01")).toEqual(["date.lejos"]);
    // February 29: a year on is February 28, so the last day is the 27th; inside the database's own year.
    expect(lastEstimateDay(new Date("2028-02-29T16:00:00Z"))).toBe(
      "2029-02-27",
    );
    expect(r("2028-02-29T16:00:00Z", "2029-02-27")).toBe(
      at("2029-02-27T14:00:00Z"),
    );
    expect(r("2028-02-29T16:00:00Z", "2029-02-28")).toEqual(["date.lejos"]);
    // 9:00 p. m. on December 21 in Costa Rica, already the 22nd in UTC: the receipt's day is the 21st.
    expect(lastEstimateDay(new Date("2026-12-22T03:00:00Z"))).toBe(
      "2027-12-20",
    );
    expect(r("2026-12-22T03:00:00Z", "2027-12-20")).toBe(
      at("2027-12-20T14:00:00Z"),
    );
    expect(r("2026-12-22T03:00:00Z", "2027-12-21")).toEqual(["date.lejos"]);
  });

  it("late in the evening, today is still Costa Rica's day, not UTC's", () => {
    // 9:00 p. m. on December 15 in Costa Rica: already December 16 in UTC.
    const late = new Date("2026-12-16T03:00:00Z");
    const r = estimateOf({ date: "2026-12-15", time: "22:00" }, late);
    expect("at" in r && r.at.toISOString()).toBe(at("2026-12-16T04:00:00Z"));
  });

  it("reads a typed field only to say what is wrong with it", () => {
    const codes = (form: Record<string, string>) => {
      const r = estimateOf(form, NOW);
      return "codes" in r ? r.codes : [];
    };
    expect(codes({})).toEqual(["date", "time"]);
    expect(codes({ dateText: "31/02/2027", time: "16:00" })).toEqual([
      "date.formato",
    ]);
    expect(codes({ date: "2026-02-30", time: "16:00" })).toEqual([
      "date.formato",
    ]);
    expect(codes({ date: "2026-12-14", time: "16:00" })).toEqual([
      "date.pasada",
    ]);
    expect(codes({ date: "2027-12-16", time: "16:00" })).toEqual([
      "date.lejos",
    ]);
    expect(codes({ date: "2026-12-16", timeText: "4:30" })).toEqual([
      "time.ampm",
    ]);
    expect(codes({ date: "2026-12-16", timeText: "25:00" })).toEqual([
      "time.formato",
    ]);
    expect(codes({ date: "2026-12-16", time: "9:00" })).toEqual([
      "time.formato",
    ]);
    expect(codes({ date: "2026-12-15", time: "10:00" })).toEqual([
      "time.pasada",
    ]);
  });

  it("each code has its words at its field", () => {
    expect(
      acceptanceErrors(["date", "time.ampm", "agreed", "acceptedBy"]),
    ).toEqual({
      date: "Elija la fecha.",
      time: "Escriba si es a. m. o p. m.",
      agreed: "Marque que el cliente revisó y está de acuerdo.",
      acceptedBy: "Escriba el nombre de quien acepta.",
    });
    expect(acceptanceErrors(["date.formato", "time.formato"])).toEqual({
      date: "Escriba la fecha como 17/12/2026, o elíjala en el calendario.",
      time: "Escriba la hora como 4:30 p. m., o elíjala en el reloj.",
    });
    expect(acceptanceErrors(["date.pasada", "time.pasada"])).toEqual({
      date: "Esa fecha ya pasó.",
      time: "Esa hora ya pasó: elija una más tarde.",
    });
    // The year's end is named, as the app writes a day (F2-J4).
    expect(acceptanceErrors(["date.lejos"], "2027-12-20")).toEqual({
      date: "Elija una fecha hasta el 20 de diciembre de 2027.",
    });
  });

  it("a picker's own check says the server's words", () => {
    const words = (code: string) => Object.values(acceptanceErrors([code]))[0];
    expect(estimateProblem.date("format")).toBe(words("date.formato"));
    expect(estimateProblem.date("early")).toBe(words("date.pasada"));
    expect(estimateProblem.date("late", "2027-12-20")).toBe(
      acceptanceErrors(["date.lejos"], "2027-12-20").date,
    );
    expect(estimateProblem.time("format")).toBe(words("time.formato"));
    expect(estimateProblem.time("ampm")).toBe(words("time.ampm"));
    expect(estimateProblem.time("early")).toBe(words("time.pasada"));
    expect(estimateProblem.date(null)).toBeNull();
  });

  it("shows as Costa Rica reads it: today, tomorrow, or the date, and the hour kept whole on a narrow screen", () => {
    expect(estimateShown(new Date("2026-12-15T22:00:00Z"), NOW)).toBe(
      "hoy, 4:00\u00a0p.\u00a0m.",
    );
    expect(estimateShown(new Date("2026-12-16T18:00:00Z"), NOW)).toBe(
      "mañana, 12:00\u00a0m.\u00a0d.",
    );
    expect(estimateShown(new Date("2026-12-18T13:45:00Z"), NOW)).toBe(
      "viernes 18 de diciembre, 7:45\u00a0a.\u00a0m.",
    );
  });
});

// F2-J5: until when a customer waits for another code.
describe("when a wait ends", () => {
  it("says the hour today, the day after today, and never a minute before it is over", () => {
    const now = new Date("2026-12-22T20:00:10Z");
    const at = (iso: string) => waitShown(new Date(iso), now);
    expect(at("2026-12-22T21:44:01Z")).toBe("a las 3:45\u00a0p.\u00a0m.");
    expect(at("2026-12-22T21:45:00Z")).toBe("a las 3:45\u00a0p.\u00a0m.");
    expect(waitShown(new Date("2026-12-22T19:05:00Z"), now)).toBe(
      "a la 1:05\u00a0p.\u00a0m.",
    );
    expect(waitShown(new Date("2026-12-22T18:00:00Z"), now)).toBe(
      "a las 12:00\u00a0m.\u00a0d.",
    );
    // Costa Rica's midnight is tomorrow's.
    expect(at("2026-12-23T06:00:00Z")).toBe("mañana, 12:00\u00a0a.\u00a0m.");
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
  it("version 1.1, in use since F2-J3, leaves the date out: the shop informs the estimated one after the diagnosis", () => {
    expect(TERMS_VERSION).toBe("1.1");
    expect(
      termsText("1.1", { name: "Taller Ñ Central", phone: "2222-3333" }),
    ).toBe(
      "El cliente revisó lo que Taller Ñ Central anotó en esta recepción (el estado del vehículo, lo que reporta y lo que deja dentro) y está de acuerdo. Taller Ñ Central le informa la fecha estimada de entrega después del diagnóstico. Taller Ñ Central usa sus datos y los del vehículo solo para atenderlo, y los guarda en servidores en los Estados Unidos. El cliente puede pedirle verlos, corregirlos o borrarlos al 2222-3333.",
    );
  });

  it("version 1.0 says what was reviewed and how the shop keeps the data, with the shop's name and phone", () => {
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
