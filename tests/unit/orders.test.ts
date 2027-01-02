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
  } as const;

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
      movedSaid({ action: "moved", to: "aprobacion", by: "Ana" }, false),
    ).toBe("Ana ya la pasó a «Esperando aprobación». Así está ahora.");
    expect(
      movedSaid({ action: "delivered", to: "entregado", by: "Ana" }, true),
    ).toBe("Usted ya la entregó. Así está ahora.");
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
