import { describe, expect, it } from "vitest";
import {
  BOARD_STATES,
  boardHref,
  dueShown,
  filterOf,
  filterParams,
  isLate,
  nextTurn,
  onBoard,
  searchFor,
  waited,
  whenShown,
} from "@/lib/board";
import { ORDER_STATES } from "@/lib/tokens";

// The board's rules (docs/f3.md, R9 and R11), in Costa Rica's time whatever the server's.
const cr = (text: string) => new Date(`${text}:00-06:00`);
const NOW = cr("2027-01-14T10:30");

describe("the board's columns", () => {
  it("are the open states, in their order", () => {
    expect(BOARD_STATES).toEqual(ORDER_STATES.slice(0, -1));
    expect(BOARD_STATES).not.toContain("entregado");
  });
});

describe("«Atrasado» (R11)", () => {
  it.each([
    ["no date yet", "reparacion", null, false],
    ["a minute before its date", "reparacion", "2027-01-14T10:31", false],
    ["the minute of its date", "reparacion", "2027-01-14T10:30", true],
    [
      "past it, in any state before ready",
      "recibido",
      "2027-01-13T17:00",
      true,
    ],
    ["past it, and ready", "listo", "2027-01-13T17:00", false],
    ["past it, and delivered", "entregado", "2027-01-13T17:00", false],
  ] as const)("%s", (_, state, at, late) => {
    expect(isLate({ state, promisedAt: at && cr(at) }, NOW)).toBe(late);
  });
});

describe("how long it has been in its state", () => {
  it.each([
    ["2027-01-14T10:30", "1 min"],
    ["2027-01-14T10:31", "1 min"],
    ["2027-01-14T09:31", "59 min"],
    ["2027-01-14T09:30", "1 h"],
    ["2027-01-13T10:31", "23 h"],
    ["2027-01-13T10:30", "1 día"],
    ["2027-01-12T10:30", "2 días"],
    ["2026-01-14T10:30", "365 días"],
  ])("since %s is %s", (at, said) => {
    expect(waited(cr(at), NOW)).toBe(said);
  });
});

describe("a day near the one it is, in Costa Rica", () => {
  it.each([
    ["2027-01-14T16:00", "hoy, 4:00\u00a0p.\u00a0m."],
    ["2027-01-15T00:00", "mañana, 12:00\u00a0a.\u00a0m."],
    ["2027-01-13T23:59", "ayer, 11:59\u00a0p.\u00a0m."],
    ["2027-01-20T08:00", "el miércoles 20, 8:00\u00a0a.\u00a0m."],
    ["2027-01-08T08:00", "el viernes 8, 8:00\u00a0a.\u00a0m."],
    ["2027-01-21T08:00", "el 21 de enero, 8:00\u00a0a.\u00a0m."],
    ["2026-12-20T08:00", "el 20 de diciembre de 2026, 8:00\u00a0a.\u00a0m."],
  ])("%s is «%s»", (at, said) => {
    expect(whenShown(cr(at), NOW)).toBe(said);
  });

  it("the card says its date, that it was, or since when a ready one waits", () => {
    const due = (state: "listo" | "reparacion", at: string | null) =>
      dueShown(
        {
          state,
          promisedAt: at ? cr(at) : null,
          since: cr("2027-01-13T15:15"),
        },
        NOW,
      );
    expect(due("reparacion", null)).toBe("Sin fecha todavía");
    expect(due("reparacion", "2027-01-14T16:00")).toBe(
      "Para hoy, 4:00\u00a0p.\u00a0m.",
    );
    expect(due("reparacion", "2027-01-13T09:00")).toBe(
      "Era para ayer, 9:00\u00a0a.\u00a0m.",
    );
    expect(due("listo", "2027-01-13T09:00")).toBe(
      "Listo desde ayer, 3:15\u00a0p.\u00a0m.",
    );
  });
});

describe("the order inside a state (R9)", () => {
  const o = (number: number, promised: string | null, received: string) => ({
    number,
    promisedAt: promised ? cr(promised) : null,
    receivedAt: cr(received),
  });
  it("the one due first goes first, the ones without a date last, by arrival", () => {
    const all = [
      o(5, null, "2027-01-12T08:00"),
      o(4, null, "2027-01-11T08:00"),
      o(3, "2027-01-16T08:00", "2027-01-10T08:00"),
      o(7, "2027-01-13T08:00", "2027-01-12T09:00"),
      o(6, "2027-01-16T08:00", "2027-01-09T08:00"),
      o(2, null, "2027-01-12T08:00"),
    ];
    expect(all.toSorted(onBoard).map((x) => x.number)).toEqual([
      7, 6, 3, 4, 2, 5,
    ]);
  });
});

describe("the search, by plate or customer", () => {
  const car = {
    plates: ["BÑR482", "XYZ999"],
    names: ["José Núñez Mora", "Repuestos D'Ávila S. A."],
  };
  it.each([
    "bñr",
    "BNR-482",
    "b ñ r 482",
    "482",
    "xyz-9",
    "nuñez",
    "NUNEZ",
    "mora jose",
    "jo nu",
    "davila",
    "d'avila",
  ])("finds it by «%s»", (q) => {
    expect(searchFor(q)(car)).toBe(true);
  });
  it.each(["ora", "pedro", "482b", "mora pedro", "-", "%", "_"])(
    "not by «%s»",
    (q) => {
      expect(searchFor(q)(car)).toBe(false);
    },
  );
});

describe("the filters, in the address", () => {
  it("reads only what there is, and writes the same back", () => {
    expect(filterOf({})).toEqual({ query: "", only: null });
    expect(filterOf({ q: "  Mora ", ver: "atrasadas" })).toEqual({
      query: "Mora",
      only: "atrasadas",
    });
    expect(filterOf({ q: ["a", "b"], ver: "detenidas" })).toEqual({
      query: "",
      only: null,
    });
    expect(filterOf({ q: "x".repeat(500) }).query).toHaveLength(120);
    expect(boardHref({ query: "", only: null })).toBe("/app");
    expect(boardHref({ query: "José Ñ", only: "atrasadas" })).toBe(
      "/app?q=Jos%C3%A9+%C3%91&ver=atrasadas",
    );
  });

  const ANA = "0b6ce4a2-1f5e-4a0b-9c1d-2e3f4a5b6c7d";
  const LUIS = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
  it("«Sin asignar», and by mechanic with whose; nobody's id, or none, is no filter", () => {
    expect(filterOf({ ver: "sin-asignar" }).only).toBe("sin-asignar");
    expect(filterOf({ ver: "mecanico", mecanico: ANA.toUpperCase() })).toEqual({
      query: "",
      only: "mecanico",
      mechanic: ANA,
    });
    for (const mecanico of ["", "ana", `${ANA}x`, [ANA, LUIS], undefined])
      expect(filterOf({ q: "mora", ver: "mecanico", mecanico })).toEqual({
        query: "mora",
        only: null,
      });
    expect(boardHref({ query: "mora", only: "mecanico", mechanic: ANA })).toBe(
      `/app?q=mora&ver=mecanico&mecanico=${ANA}`,
    );
  });

  it("a mechanic's board opens on «Mías», and only then: a search or a filter in the address opens as it is (R12)", () => {
    const mine = { query: "", only: "mecanico", mechanic: ANA };
    expect(filterOf({}, ANA)).toEqual(mine);
    expect(filterOf({ aviso: "salio" }, ANA)).toEqual(mine);
    for (const [params, ask] of [
      [{ ver: "todas" }, { query: "", only: null }],
      [{ ver: "atrasadas" }, { query: "", only: "atrasadas" }],
      [{ q: "mora" }, { query: "mora", only: null }],
      [
        { ver: "mecanico", mecanico: LUIS },
        { query: "", only: "mecanico", mechanic: LUIS },
      ],
    ] as const) {
      expect(filterOf(params, ANA)).toEqual(ask);
      // The same address, whoever opens it.
      expect(filterOf(params)).toEqual(ask);
    }
  });

  it("«Todas» is said in a mechanic's address, so it never opens on «Mías» again", () => {
    const all = { query: "", only: null };
    expect(boardHref(all, ANA)).toBe("/app?ver=todas");
    expect(filterOf({ ver: "todas" }, ANA)).toEqual(all);
    expect(filterParams(all, ANA)).toEqual({ ver: "todas" });
    expect(filterParams(all)).toEqual({});
    expect(filterParams({ only: "mecanico", mechanic: ANA }, ANA)).toEqual({
      ver: "mecanico",
      mecanico: ANA,
    });
  });
});

describe("when the board changes by the clock alone", () => {
  it("is the next date to pass, or the day's end, whichever comes first", () => {
    const at = (state: "listo" | "reparacion", promised: string) => ({
      state,
      promisedAt: cr(promised),
    });
    expect(nextTurn([], NOW)).toEqual(cr("2027-01-15T00:00"));
    expect(
      nextTurn(
        [
          at("reparacion", "2027-01-14T16:00"),
          at("reparacion", "2027-01-14T11:00"),
          at("reparacion", "2027-01-14T09:00"),
          at("listo", "2027-01-14T10:45"),
        ],
        NOW,
      ),
    ).toEqual(cr("2027-01-14T11:00"));
    expect(nextTurn([at("reparacion", "2027-01-15T09:00")], NOW)).toEqual(
      cr("2027-01-15T00:00"),
    );
  });
});
