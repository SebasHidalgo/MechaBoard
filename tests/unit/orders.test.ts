import { describe, expect, it } from "vitest";
import {
  eventSaid,
  movedSaid,
  NEXT_STEP,
  ORDER_STATE_LABEL,
  orderNumber,
  sameDay,
} from "@/lib/orders";
import { ORDER_STATES } from "@/lib/tokens";
import { orderMove } from "@/shared/order-moves";

// A work order in words (docs/f3.md, F3-A).
describe("an order's words", () => {
  const event = {
    from: "diagnostico",
    to: "entregado",
    by: "Lucía Ñ",
    deliveredTo: "Beto Ñ",
    reason: null,
    given: null,
    had: null,
    own: false,
  } as const;
  const hands = { to: null, given: null, had: null, own: false } as const;

  it("its number is its reception's, and grows past four digits", () => {
    expect(orderNumber(142)).toBe("OT-0142");
    expect(orderNumber(12345)).toBe("OT-12345");
  });

  it("every open state has a name, what it waits for and one step that the map allows", () => {
    for (const [i, s] of ORDER_STATES.entries()) {
      expect(ORDER_STATE_LABEL[s]).toBeTruthy();
      if (s === "entregado") continue;
      expect(NEXT_STEP[s].label).toBeTruthy();
      expect(orderMove(s, ORDER_STATES[i + 1], null)).not.toBeNull();
    }
  });

  it("each event is a sentence with who, and whoever left the shop keeps their name", () => {
    expect(eventSaid({ ...event, action: "delivered" })).toBe(
      "Lucía Ñ entregó el vehículo a Beto Ñ antes de terminar, desde «Diagnóstico».",
    );
    expect(eventSaid({ ...event, action: "delivered", from: "listo" })).toBe(
      "Lucía Ñ entregó el vehículo a Beto Ñ.",
    );
    // Once erased, who took it is no longer said.
    expect(
      eventSaid({
        ...event,
        action: "delivered",
        from: "listo",
        deliveredTo: null,
      }),
    ).toBe("Lucía Ñ entregó el vehículo.");
    expect(
      eventSaid({ ...event, action: "created", from: null, by: null }),
    ).toBe("Se recibió el vehículo y se abrió la orden.");
    for (const action of ["moved", "sent_back", "reopened", "voided"])
      expect(eventSaid({ ...event, action }), action).toMatch(/^Lucía Ñ .+\.$/);
  });

  it("a page left behind says who moved it and to what, or «Usted» from another tab", () => {
    expect(
      movedSaid(
        { ...hands, action: "moved", to: "aprobacion", by: "Ana" },
        { mine: false },
      ),
    ).toBe("Ana ya la pasó a «Esperando aprobación». Así está ahora.");
    expect(
      movedSaid(
        { ...hands, action: "delivered", to: "entregado", by: "Ana" },
        { mine: true },
      ),
    ).toBe("Usted ya la entregó. Así está ahora.");
  });

  // F3-C: who has it, by the names they had then.
  it.each([
    [
      { action: "assigned", given: "Marcos", own: true, by: "Marcos" },
      "Marcos tomó la orden.",
      "Marcos ya la tomó. Así está ahora.",
    ],
    [
      { action: "assigned", given: "Ana", had: "Marcos", own: true, by: "Ana" },
      "Ana tomó la orden. La tenía Marcos.",
      "Ana ya la tomó. Así está ahora.",
    ],
    [
      { action: "assigned", given: "Marcos" },
      "Ana le asignó la orden a Marcos.",
      "Ana se la asignó a Marcos. Así está ahora.",
    ],
    [
      { action: "assigned", given: "Marcos", had: "Pedro" },
      "Ana le asignó la orden a Marcos. La tenía Pedro.",
      "Ana se la asignó a Marcos. Así está ahora.",
    ],
    [
      { action: "unassigned", had: "Pedro" },
      "Ana dejó la orden sin asignar. La tenía Pedro.",
      "Ana la dejó sin asignar. Así está ahora.",
    ],
    [
      { action: "unassigned", had: "Ana", own: true },
      "Ana dejó la orden, que tenía a cargo: quedó sin asignar.",
      "Ana la dejó sin asignar. Así está ahora.",
    ],
    [
      { action: "mechanic_left", had: "Pedro" },
      "Ana quitó a Pedro del taller: la orden quedó sin asignar.",
      "Pedro ya no está en el taller, y la orden quedó sin asignar. Así está ahora.",
    ],
    [
      { action: "mechanic_left", had: "Pedro", own: true, by: "Pedro" },
      "Pedro salió del taller: la orden quedó sin asignar.",
      "Pedro ya no está en el taller, y la orden quedó sin asignar. Así está ahora.",
    ],
    // An account deleted by hand: nobody of the shop did it.
    [
      { action: "mechanic_left", had: "Pedro", by: null },
      "Pedro ya no está en el taller: la orden quedó sin asignar.",
      "Pedro ya no está en el taller, y la orden quedó sin asignar. Así está ahora.",
    ],
  ])("who has it: %o", (e, said, meanwhile) => {
    const all = { ...event, from: null, ...hands, by: "Ana", ...e };
    expect(eventSaid(all)).toBe(said);
    expect(movedSaid(all, { mine: false })).toBe(meanwhile);
  });

  it("who has it, said to the person who has it or who did it; a reopening says whom it lost", () => {
    const given = {
      ...hands,
      action: "assigned",
      given: "Marcos",
      by: "Ana",
    };
    expect(movedSaid(given, { mine: false, toMe: true })).toBe(
      "Ana se la asignó a usted. Así está ahora.",
    );
    expect(movedSaid({ ...given, own: true }, { mine: true, toMe: true })).toBe(
      "Usted ya la tomó. Así está ahora.",
    );
    expect(
      eventSaid({
        ...event,
        action: "reopened",
        from: "entregado",
        to: "listo",
        had: "Pedro",
      }),
    ).toBe(
      "Lucía Ñ reabrió la entrega: volvió a «Listo». Quedó sin asignar: la tenía Pedro.",
    );
  });

  it("a delivery's day is Costa Rica's, not the server's", () => {
    const at = (s: string) => new Date(s);
    expect(
      sameDay(at("2027-01-05T18:00:00Z"), at("2027-01-06T05:59:00Z")),
    ).toBe(true);
    expect(
      sameDay(at("2027-01-06T05:59:00Z"), at("2027-01-06T06:00:00Z")),
    ).toBe(false);
  });
});
