import { describe, expect, it } from "vitest";
import {
  codesFromAddress,
  customerFieldErrors,
  repeatedFromAddress,
} from "@/lib/customer-form";

// The customer form's answers (F2-D): each problem at its field, by a code that can travel in the address.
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

  it("takes from the address only codes it knows", () => {
    expect(
      codesFromAddress("name,idNumber.nite,<b>,phone.repetido,notes.repetido"),
    ).toEqual(["name", "idNumber.nite", "phone.repetido"]);
    expect(customerFieldErrors(codesFromAddress("companyId.repetido"))).toEqual(
      { companyId: "Ya existe un cliente con esta identificación." },
    );
    expect(codesFromAddress(undefined)).toEqual([]);
  });

  it("reads a repeated record from the address only with a real id", () => {
    const id = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
    expect(repeatedFromAddress(`phone.${id}`)).toEqual({ field: "phone", id });
    expect(repeatedFromAddress(`companyId.${id}`)).toEqual({
      field: "companyId",
      id,
    });
    expect(repeatedFromAddress("phone.Ñ")).toBeNull();
    expect(repeatedFromAddress(`notes.${id}`)).toBeNull();
    expect(repeatedFromAddress(undefined)).toBeNull();
  });
});
