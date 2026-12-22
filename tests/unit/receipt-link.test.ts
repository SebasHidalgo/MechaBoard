import { describe, expect, it } from "vitest";
import { receiptMessage, receiptWhatsApp } from "@/lib/receipt-link";

// The customer's link sent by WhatsApp (docs/f2.md, R10, F2-J, F2-J3, F2-J4): greeting, shop, plate, the estimated date or when it comes, the code, link; under 500 characters.

const link = `https://www.mechaboard.com/r/${"a".repeat(43)}`;
const estimatedAt = new Date("2027-01-15T22:00:00Z");
const base = {
  shopName: "Taller Ñandú",
  plate: "ABC123",
  noPlate: false,
  estimatedAt: null,
  pending: false,
  link,
};

describe("the WhatsApp message", () => {
  it("greets, names the shop and the plate, says the estimated date, and ends with the link", () => {
    const m = receiptMessage({ ...base, estimatedAt });
    expect(m).toMatch(/^Hola/);
    expect(m).toContain("Taller Ñandú");
    expect(m).toContain("placa ABC-123");
    expect(m).toContain(
      "Fecha estimada: viernes 15 de enero, 4:00\u00a0p.\u00a0m.",
    );
    expect(m).not.toContain("prome");
    expect(m.endsWith(link)).toBe(true);
  });

  it("before the diagnosis, says the shop informs the estimated date after it", () => {
    const m = receiptMessage(base);
    expect(m).toContain(
      "La fecha estimada se la informamos después del diagnóstico.",
    );
    expect(m.endsWith(link)).toBe(true);
  });

  it("asks a customer who has not accepted to review it and accept it there", () => {
    const m = receiptMessage({ ...base, pending: true });
    expect(m).toContain("Revise lo anotado y las fotos, y acéptelo aquí:");
    expect(m.endsWith(link)).toBe(true);
  });

  it("says a code will reach their email before the page opens, before the link (F2-J4)", () => {
    for (const pending of [false, true]) {
      const m = receiptMessage({ ...base, pending });
      expect(m).toContain(
        "El enlace le pide un código que le enviamos a su correo.",
      );
      expect(m.indexOf("código")).toBeLessThan(m.indexOf(link));
    }
  });

  it("names a vehicle without a plate by its identifier", () => {
    const m = receiptMessage({ ...base, plate: "VIN9X", noPlate: true });
    expect(m).toContain("sin placa, VIN9X");
    expect(m).not.toContain("placa VIN");
  });

  it("stays under 500 characters with the longest shop name and plate", () => {
    for (const pending of [false, true])
      for (const at of [null, new Date("2027-09-30T15:45:00Z")]) {
        const m = receiptMessage({
          shopName: "Ñ".repeat(120),
          plate: "X".repeat(40),
          noPlate: true,
          estimatedAt: at,
          pending,
          link,
        });
        expect(m.length).toBeLessThan(500);
      }
  });
});

describe("the wa.me link", () => {
  it("opens the customer's chat with the message written", () => {
    const href = receiptWhatsApp("+50688881234", "Hola: ¿listo? ñ & más");
    expect(href).toBe(
      `https://wa.me/50688881234?text=${encodeURIComponent("Hola: ¿listo? ñ & más")}`,
    );
  });
});
