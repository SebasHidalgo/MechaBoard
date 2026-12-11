import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";
import {
  ID_TYPE_LABEL,
  idMasked,
  idShown,
  phoneShown,
  plateLine,
  plateShown,
  trailLine,
  vehicleTrailLine,
  vehicleLine,
  whatsappLink,
} from "@/lib/customer-display";

// How the screens show what the database stores (docs/f2.md, R1 and R5).
describe("a customer's data on screen", () => {
  it("shows a Costa Rican phone as 8888-1234, another country's whole", () => {
    expect(phoneShown("+50688881234")).toBe("8888-1234");
    expect(phoneShown("+50622223333")).toBe("2222-3333");
    expect(phoneShown("+15551234567")).toBe("+1 555 123 4567");
    expect(phoneShown("+525512345678")).toBe("+52 551 234 5678");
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
    expect(idMasked(null)).toBe("••••");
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

describe("a customer's trail in words", () => {
  const at = {
    actorId: "a",
    actorName: "Ana Ñandú",
    detail: null,
    vehicle: null,
  };
  it("says who did what, never a value", () => {
    expect(trailLine({ ...at, action: "customer.created" })).toBe(
      "Ana Ñandú agregó el cliente.",
    );
    expect(
      trailLine({
        ...at,
        action: "customer.updated",
        detail: "name,has_whatsapp,id",
      }),
    ).toBe(
      "Ana Ñandú cambió el nombre, el WhatsApp del fijo y la identificación.",
    );
    expect(
      trailLine({
        ...at,
        action: "vehicle.updated",
        detail: "color",
        vehicle: { plate: "BÑR482", noPlate: false },
      }),
    ).toBe("Ana Ñandú cambió el color del vehículo BÑR-482.");
    expect(
      trailLine({
        ...at,
        action: "vehicle.owner_changed",
        vehicle: { plate: "BÑR482", noPlate: false },
      }),
    ).toBe("Ana Ñandú le pasó a este cliente el vehículo BÑR-482.");
  });

  it("names the other owner on both sides of an owner change", () => {
    const vehicle = { plate: "BÑR482", noPlate: false };
    expect(
      trailLine({
        ...at,
        action: "vehicle.owner_left",
        vehicle,
        other: { name: "Beto Ñ" },
      }),
    ).toBe("Ana Ñandú le pasó el vehículo BÑR-482 a Beto Ñ.");
    expect(
      trailLine({
        ...at,
        action: "vehicle.owner_changed",
        vehicle,
        other: { name: "Carla Ñ" },
      }),
    ).toBe(
      "Ana Ñandú le pasó a este cliente el vehículo BÑR-482, que era de Carla Ñ.",
    );
    expect(
      trailLine({
        ...at,
        action: "vehicle.owner_left",
        vehicle,
        other: { name: null },
      }),
    ).toBe("Ana Ñandú le pasó el vehículo BÑR-482 a un cliente borrado.");
  });

  it("names one who left, and a change outside the app", () => {
    expect(
      trailLine({
        ...at,
        actorName: null,
        action: "vehicle.created",
        vehicle: { plate: "ÑA1", noPlate: true },
      }),
    ).toBe("Alguien que ya no está agregó el vehículo ÑA1.");
    expect(
      trailLine({
        ...at,
        actorId: null,
        actorName: null,
        action: "customer.erased",
      }),
    ).toBe(`${brand.name} borró los datos del cliente.`);
  });
});

describe("a vehicle's trail in words", () => {
  const at = {
    actorId: "a",
    actorName: "Ana Ñandú",
    detail: null,
    customer: { name: "Beto Ñ" },
    other: null,
  };
  it("says who added it, changed it or moved it, naming its owners", () => {
    expect(vehicleTrailLine({ ...at, action: "vehicle.created" })).toBe(
      "Ana Ñandú agregó el vehículo a Beto Ñ.",
    );
    expect(
      vehicleTrailLine({
        ...at,
        action: "vehicle.updated",
        detail: "plate,color",
      }),
    ).toBe("Ana Ñandú cambió la placa y el color.");
    expect(
      vehicleTrailLine({
        ...at,
        action: "vehicle.owner_changed",
        other: { name: "Carla Ñ" },
      }),
    ).toBe("Ana Ñandú cambió el dueño: de Carla Ñ a Beto Ñ.");
    expect(
      vehicleTrailLine({
        ...at,
        action: "vehicle.owner_changed",
        customer: { name: null },
      }),
    ).toBe("Ana Ñandú le pasó el vehículo a un cliente borrado.");
  });
});

describe("a vehicle's plate in a line", () => {
  it("names a plate as one, and a free identifier as no plate", () => {
    expect(plateLine("BÑR482", false)).toBe("Placa BÑR-482");
    expect(plateLine("ÑTDBR32E720012345", true)).toBe(
      "Sin placa · ÑTDBR32E720012345",
    );
  });
});

describe("a vehicle in a list", () => {
  it("reads its make, model and year, and its colour", () => {
    expect(
      vehicleLine({
        make: "Toyota",
        model: "Hilux",
        year: 2019,
        color: "silver",
        kind: "pickup_suv",
      }),
    ).toBe("Toyota Hilux 2019 · Plateado");
    expect(
      vehicleLine({
        make: null,
        model: null,
        year: null,
        color: null,
        kind: "motorcycle",
      }),
    ).toBe("Moto");
  });
});
