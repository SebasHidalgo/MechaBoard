import { describe, expect, it } from "vitest";
import { firstValue, typedBack } from "@/lib/first-value";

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

// PR #61's red shard: typing while React took the page over landed after the first read, and the stale read was written back over it.
describe("typedBack", () => {
  it("puts back what was typed before the scripts only where React wrote the saved text over it", () => {
    expect(typedBack("Escrito antes.", "", "")).toBe("Escrito antes.");
    expect(
      typedBack("Escrito antes.", "Guardado antes.", "Guardado antes."),
    ).toBe("Escrito antes.");
  });

  it("puts back a field cleared before the scripts, where React wrote its saved text again", () => {
    expect(typedBack("", "Guardado antes.", "Guardado antes.")).toBe("");
  });

  it("never writes over what was typed since the read", () => {
    expect(typedBack("", "Se recibió por error.", "")).toBeNull();
    expect(typedBack("Escrito", "Escrito antes y después.", "")).toBeNull();
    expect(typedBack("Igual.", "Igual.", "")).toBeNull();
    expect(typedBack(null, "", "")).toBeNull();
  });
});
