import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";

describe("brand", () => {
  it("exposes the product name and tagline", () => {
    expect(brand.name).toBe("Llave");
    expect(brand.tagline.length).toBeGreaterThan(0);
  });
  it("has a contact email and a wa.me number in international form", () => {
    expect(brand.email).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/);
    expect(brand.whatsapp.wa).toMatch(/^506[5-8]\d{7}$/);
  });
});
