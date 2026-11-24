import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";

describe("brand", () => {
  it("exposes the product name and tagline", () => {
    expect(brand.name).toBe("Llave");
    expect(brand.tagline.length).toBeGreaterThan(0);
  });
});
