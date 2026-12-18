import { describe, expect, it } from "vitest";
import { firstValue } from "@/lib/first-value";

// main's red run after #59: React wrote a text area's saved text in a try it threw away, and its second try read that text as typed.
describe("firstValue", () => {
  it("keeps what a field held the first time it was read, whatever was written into it since", () => {
    const area = { value: "Escrito antes de los scripts." };
    expect(firstValue(area)).toBe("Escrito antes de los scripts.");
    area.value = "Guardado antes.";
    expect(firstValue(area)).toBe("Escrito antes de los scripts.");
  });

  it("reads each field apart", () => {
    const report = { value: "El reporte." };
    const notes = { value: "Las notas." };
    expect(firstValue(report)).toBe("El reporte.");
    expect(firstValue(notes)).toBe("Las notas.");
  });
});
