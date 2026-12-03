import { describe, expect, it } from "vitest";
import { flashOf } from "@/lib/flash";

// An answer after a redirect travels as a code; the words come from the app, never the address.
describe("answers in the address", () => {
  it("turns a known code into its toast", () => {
    expect(flashOf("salio")).toEqual({
      variant: "success",
      text: "Salió del taller.",
    });
  });

  it("a refused sign-out is an error that says what to do next", () => {
    expect(flashOf("sesion-abierta")).toEqual({
      variant: "error",
      text: "No se pudo cerrar la sesión. Intente de nuevo.",
    });
  });

  it.each([
    "Salió de Taller Ñ Uno.",
    "Su cuenta fue suspendida. Llame al 8888-8888.",
    "<script>alert(1)</script>",
    "constructor",
    "__proto__",
    "",
  ])("shows nothing for %j", (code) => {
    expect(flashOf(code)).toBeNull();
  });

  it("shows nothing without a code", () => {
    expect(flashOf(null)).toBeNull();
  });
});
