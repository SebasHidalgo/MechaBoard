import { describe, expect, it } from "vitest";
import { customerFieldErrors } from "@/lib/customer-form";

// The customer form's answers (F2-D): each problem at its field, by its code.
describe("the customer form's messages", () => {
  it("says each field's problem, the identification's by its type", () => {
    expect(
      customerFieldErrors(["name", "idNumber.dimex", "companyId"]),
    ).toEqual({
      name: "Escriba el nombre, hasta 120 letras.",
      idNumber: "El DIMEX tiene 11 o 12 dígitos.",
      companyId:
        "Escriba la cédula jurídica de la empresa: 10 dígitos, por ejemplo 3-101-123456.",
    });
  });

  it("names who already has the phone or the identification", () => {
    expect(
      customerFieldErrors(["phone.repetido"], { name: "Begoña Núñez" }),
    ).toEqual({
      phone: "Ya existe un cliente con este teléfono: Begoña Núñez.",
    });
    expect(customerFieldErrors(["companyId.repetido"], { name: null })).toEqual(
      {
        companyId: "Ya existe un cliente con esta identificación.",
      },
    );
  });

  it("puts what is not a field's under the form, as a toast", () => {
    expect(customerFieldErrors(["cliente.borrado"])).toEqual({
      cliente: "Ese cliente fue borrado: sus datos ya no se pueden cambiar.",
    });
  });

  it("says reception's identification limit at the identification's field", () => {
    expect(customerFieldErrors(["idNumber.limite"]).idNumber).toMatch(
      /límite de identificaciones/,
    );
    expect(customerFieldErrors(["companyId.limite"]).companyId).toMatch(
      /límite de identificaciones/,
    );
  });
});
