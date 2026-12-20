import { describe, expect, it } from "vitest";
import { receiptMessage, receiptWhatsApp } from "@/lib/receipt-link";

// The customer's link sent by WhatsApp (docs/f2.md, R10, F2-J): greeting, shop, plate, link, promised date; under 500 characters.

const link = `https://www.mechaboard.com/r/${"a".repeat(43)}`;
const promisedAt = new Date("2027-01-15T22:00:00Z");

describe("the WhatsApp message", () => {
  it("greets, names the shop and the plate, says when it is promised, and ends with the link", () => {
    const m = receiptMessage({
      shopName: "Taller Ñandú",
      plate: "ABC123",
      noPlate: false,
      promisedAt,
      link,
    });
    expect(m).toMatch(/^Hola/);
    expect(m).toContain("Taller Ñandú");
    expect(m).toContain("placa ABC-123");
    expect(m).toContain("viernes 15 de enero, 4:00\u00a0p.\u00a0m.");
    expect(m.endsWith(link)).toBe(true);
  });

  it("names a vehicle without a plate by its identifier", () => {
    const m = receiptMessage({
      shopName: "Taller Ñandú",
      plate: "VIN9X",
      noPlate: true,
      promisedAt,
      link,
    });
    expect(m).toContain("sin placa, VIN9X");
    expect(m).not.toContain("placa VIN");
  });

  it("stays under 500 characters with the longest shop name and plate", () => {
    const m = receiptMessage({
      shopName: "Ñ".repeat(120),
      plate: "X".repeat(40),
      noPlate: true,
      promisedAt: new Date("2027-09-30T15:45:00Z"),
      link,
    });
    expect(m.length).toBeLessThan(500);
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
