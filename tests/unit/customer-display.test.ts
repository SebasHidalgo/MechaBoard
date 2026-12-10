import { describe, expect, it } from "vitest";
import {
  ID_TYPE_LABEL,
  idMasked,
  idShown,
  phoneShown,
  plateShown,
  whatsappLink,
} from "@/lib/customer-display";

// How the screens show what the database stores (docs/f2.md, R1 and R5).
describe("a customer's data on screen", () => {
  it("shows a Costa Rican phone as 8888-1234, another country's whole", () => {
    expect(phoneShown("+50688881234")).toBe("8888-1234");
    expect(phoneShown("+50622223333")).toBe("2222-3333");
    expect(phoneShown("+15551234567")).toBe("+15551234567");
  });

  it("links WhatsApp by the stored digits", () => {
    expect(whatsappLink("+50688881234")).toBe("https://wa.me/50688881234");
  });

  it("shows a plate with a hyphen between its letters and digits", () => {
    expect(plateShown("BÑR482", false)).toBe("BÑR-482");
    expect(plateShown("CLÑ1234", false)).toBe("CLÑ-1234");
    expect(plateShown("123456", false)).toBe("123456");
    expect(plateShown("ÑMOTO99", true)).toBe("ÑMOTO99");
  });

  it("writes a cédula in its groups, other identifications as stored", () => {
    expect(idShown("cedula_fisica", "102340567")).toBe("1-0234-0567");
    expect(idShown("cedula_juridica", "3101123456")).toBe("3-101-123456");
    expect(idShown("dimex", "155812345678")).toBe("155812345678");
    expect(idShown("passport", "ÑA12345")).toBe("ÑA12345");
  });

  it("hides all but the last 4 digits for reception", () => {
    expect(idMasked("0567")).toBe("•••• 0567");
  });

  it("names every identification type", () => {
    expect(ID_TYPE_LABEL).toEqual({
      cedula_fisica: "Cédula física",
      cedula_juridica: "Cédula jurídica",
      dimex: "DIMEX",
      nite: "NITE",
      passport: "Pasaporte",
    });
  });
});
