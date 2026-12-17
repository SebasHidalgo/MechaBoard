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
import type { Line } from "@/lib/line";

const text = (l: Line) =>
  l.map((p) => (typeof p === "string" ? p : p.text)).join("");
const links = (l: Line) => l.filter((p) => typeof p !== "string");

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
    expect(text(trailLine({ ...at, action: "customer.created" }))).toBe(
      "Ana Ñandú agregó el cliente.",
    );
    expect(
      text(
        trailLine({
          ...at,
          action: "customer.updated",
          detail: "name,has_whatsapp,id",
        }),
      ),
    ).toBe(
      "Ana Ñandú cambió el nombre, el WhatsApp del fijo y la identificación.",
    );
    expect(
      text(
        trailLine({
          ...at,
          action: "vehicle.updated",
          detail: "color",
          vehicleId: "v",
          vehicle: { plate: "BÑR482", noPlate: false },
        }),
      ),
    ).toBe("Ana Ñandú cambió el color del vehículo BÑR-482.");
    expect(
      text(
        trailLine({
          ...at,
          action: "vehicle.owner_changed",
          vehicle: { plate: "BÑR482", noPlate: false },
        }),
      ),
    ).toBe("Ana Ñandú le pasó a este cliente el vehículo BÑR-482.");
  });

  it("names the other owner on both sides of an owner change", () => {
    const vehicle = { plate: "BÑR482", noPlate: false };
    expect(
      text(
        trailLine({
          ...at,
          action: "vehicle.owner_left",
          vehicle,
          other: { name: "Beto Ñ" },
        }),
      ),
    ).toBe("Ana Ñandú le pasó el vehículo BÑR-482 a Beto Ñ.");
    expect(
      text(
        trailLine({
          ...at,
          action: "vehicle.owner_changed",
          vehicle,
          other: { name: "Carla Ñ" },
        }),
      ),
    ).toBe(
      "Ana Ñandú le pasó a este cliente el vehículo BÑR-482, que era de Carla Ñ.",
    );
    expect(
      text(
        trailLine({
          ...at,
          action: "vehicle.owner_left",
          vehicle,
          other: { name: null },
        }),
      ),
    ).toBe("Ana Ñandú le pasó el vehículo BÑR-482 a un cliente borrado.");
  });

  it("names one who left, and a change outside the app", () => {
    expect(
      text(
        trailLine({
          ...at,
          actorName: null,
          action: "vehicle.created",
          vehicle: { plate: "ÑA1", noPlate: true },
        }),
      ),
    ).toBe("Alguien que ya no está agregó el vehículo ÑA1.");
    expect(
      text(
        trailLine({
          ...at,
          actorId: null,
          actorName: null,
          action: "customer.erased",
        }),
      ),
    ).toBe(`${brand.name} borró los datos del cliente.`);
  });
});

describe("a trail's names that link (Group 4 of F2-E2)", () => {
  const at = { actorId: "a", actorName: "Ana Ñandú", detail: null };
  const vehicle = { plate: "BÑR482", noPlate: false };
  const team = "/app/ajustes/equipo#persona-a";
  it("links the person to Equipo's row, the vehicle and the other customer to their pages", () => {
    expect(
      links(
        trailLine(
          {
            ...at,
            action: "vehicle.owner_left",
            vehicleId: "v",
            vehicle,
            other: { id: "c", name: "Beto Ñ" },
          },
          { team: true },
        ),
      ),
    ).toEqual([
      { text: "Ana Ñandú", href: team },
      { text: "BÑR-482", href: "/app/vehiculos/v" },
      { text: "Beto Ñ", href: "/app/clientes/c" },
    ]);
    expect(
      links(
        vehicleTrailLine(
          {
            ...at,
            action: "vehicle.owner_changed",
            customer: { id: "b", name: "Beto Ñ" },
            other: { id: "c", name: "Carla Ñ" },
          },
          { team: true },
        ),
      ),
    ).toEqual([
      { text: "Ana Ñandú", href: team },
      { text: "Carla Ñ", href: "/app/clientes/c" },
      { text: "Beto Ñ", href: "/app/clientes/b" },
    ]);
  });

  it("leaves as text what the viewer cannot open, and what is gone", () => {
    // A role that does not see Equipo: the person is a name only.
    expect(
      links(
        trailLine(
          { ...at, action: "vehicle.created", vehicleId: "v", vehicle },
          { team: false },
        ),
      ),
    ).toEqual([{ text: "BÑR-482", href: "/app/vehiculos/v" }]);
    // One who left, a change outside the app, an erased customer, a vehicle no longer there.
    const gone = trailLine(
      {
        ...at,
        actorName: null,
        action: "vehicle.owner_left",
        vehicleId: "v",
        vehicle: null,
        other: { id: "c", name: null },
      },
      { team: true },
    );
    expect(text(gone)).toBe(
      "Alguien que ya no está le pasó un vehículo a un cliente borrado.",
    );
    expect(links(gone)).toEqual([]);
    expect(
      links(
        vehicleTrailLine(
          {
            ...at,
            actorId: null,
            actorName: null,
            action: "vehicle.created",
            customer: { id: "b", name: null },
            other: null,
          },
          { team: true },
        ),
      ),
    ).toEqual([]);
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
    expect(text(vehicleTrailLine({ ...at, action: "vehicle.created" }))).toBe(
      "Ana Ñandú agregó el vehículo a Beto Ñ.",
    );
    expect(
      text(
        vehicleTrailLine({
          ...at,
          action: "vehicle.updated",
          detail: "plate,color",
        }),
      ),
    ).toBe("Ana Ñandú cambió la placa y el color.");
    expect(
      text(
        vehicleTrailLine({
          ...at,
          action: "vehicle.owner_changed",
          other: { name: "Carla Ñ" },
        }),
      ),
    ).toBe("Ana Ñandú cambió el dueño: de Carla Ñ a Beto Ñ.");
    expect(
      text(
        vehicleTrailLine({
          ...at,
          action: "vehicle.owner_changed",
          customer: { name: null },
        }),
      ),
    ).toBe("Ana Ñandú le pasó el vehículo a un cliente borrado.");
  });
});

describe("a reception's lines in the trails (F2-F)", () => {
  const vehicle = { plate: "BÑR482", noPlate: false };
  const at: { actorId: string | null; actorName: string | null; detail: null } =
    { actorId: "a", actorName: "Ana Ñandú", detail: null };
  it("says who started it, who discarded it, and that one expired or went with its customer", () => {
    const customer = (action: string, who = at) =>
      text(trailLine({ ...who, action, vehicleId: "v", vehicle }));
    expect(customer("reception.started")).toBe(
      "Ana Ñandú empezó a recibir el vehículo BÑR-482.",
    );
    expect(customer("reception.discarded")).toBe(
      "Ana Ñandú descartó la recepción en curso del vehículo BÑR-482.",
    );
    expect(customer("reception.erased")).toBe(
      "Ana Ñandú descartó la recepción en curso del vehículo BÑR-482 al borrar los datos de su cliente.",
    );
    expect(
      customer("reception.expired", {
        ...at,
        actorId: null,
        actorName: null,
      }),
    ).toBe(
      `${brand.name} descartó la recepción en curso del vehículo BÑR-482: pasó 7 días sin cambios.`,
    );
    const own = (action: string) =>
      text(
        vehicleTrailLine({
          ...at,
          action,
          customer: { name: "Beto Ñ" },
          other: null,
        }),
      );
    expect(own("reception.started")).toBe("Ana Ñandú empezó a recibirlo.");
    expect(own("reception.discarded")).toBe(
      "Ana Ñandú descartó la recepción en curso.",
    );
    expect(own("reception.erased")).toBe(
      "Ana Ñandú descartó la recepción en curso al borrar los datos de su cliente.",
    );
    expect(own("reception.expired")).toBe(
      "Ana Ñandú descartó la recepción en curso: pasó 7 días sin cambios.",
    );
  });

  it("says who received it, with the reception's number and its page (F2-H)", () => {
    const reception = { id: "r", number: 142 };
    const customer = trailLine({
      ...at,
      action: "reception.received",
      vehicleId: "v",
      vehicle,
      reception,
    });
    expect(text(customer)).toBe(
      "Ana Ñandú recibió el vehículo BÑR-482: recepción R-0142.",
    );
    expect(links(customer)).toEqual([
      { text: "BÑR-482", href: "/app/vehiculos/v" },
      { text: "R-0142", href: "/app/recepciones/r" },
    ]);
    const own = vehicleTrailLine({
      ...at,
      action: "reception.received",
      customer: { name: "Beto Ñ" },
      other: null,
      reception,
    });
    expect(text(own)).toBe("Ana Ñandú lo recibió: recepción R-0142.");
    expect(links(own)).toEqual([
      { text: "R-0142", href: "/app/recepciones/r" },
    ]);
  });
});

describe("a received reception corrected or voided, in the trails (F2-H2)", () => {
  const at = { actorId: "a", actorName: "Ana Ñandú", detail: null };
  const reception = { id: "r", number: 142 };
  const vehicle = { plate: "BÑR482", noPlate: false };
  const customer = (action: string, detail: string | null = null) =>
    trailLine({ ...at, action, detail, vehicleId: "v", vehicle, reception });
  const own = (action: string, detail: string | null = null) =>
    vehicleTrailLine({
      ...at,
      action,
      detail,
      customer: { name: "Beto Ñ" },
      other: null,
      reception,
    });

  it("says who corrected it and which parts, never their values, with its page", () => {
    const line = customer(
      "reception.corrected",
      "brought_by,odometer,fuel,promise",
    );
    expect(text(line)).toBe(
      "Ana Ñandú corrigió la recepción R-0142 del vehículo BÑR-482: quién lo trae, el kilometraje, el combustible y la hora prometida.",
    );
    expect(links(line)).toEqual([
      { text: "R-0142", href: "/app/recepciones/r" },
      { text: "BÑR-482", href: "/app/vehiculos/v" },
    ]);
    expect(
      text(own("reception.corrected", "reported,damages,belongings")),
    ).toBe(
      "Ana Ñandú corrigió la recepción R-0142: lo que dice el cliente, los daños y las pertenencias.",
    );
  });

  it("says who voided it, never why", () => {
    expect(text(customer("reception.voided"))).toBe(
      "Ana Ñandú anuló la recepción R-0142 del vehículo BÑR-482.",
    );
    expect(text(own("reception.voided"))).toBe(
      "Ana Ñandú anuló la recepción R-0142.",
    );
  });
});

describe("«Guardar lo mío» in the trails (F2-F2)", () => {
  it("says who saved over someone else's, and what", () => {
    const at = {
      actorId: "a",
      actorName: "Ana Ñandú",
      action: "reception.replaced",
      detail: "reported,fuel,damages",
    };
    expect(
      text(
        trailLine({
          ...at,
          vehicleId: "v",
          vehicle: { plate: "BÑR482", noPlate: false },
        }),
      ),
    ).toBe(
      "Ana Ñandú guardó lo suyo sobre lo que otra persona había guardado en la recepción en curso del vehículo BÑR-482: lo que dice el cliente, el combustible y los daños.",
    );
    expect(
      text(
        vehicleTrailLine({ ...at, customer: { name: "Beto Ñ" }, other: null }),
      ),
    ).toBe(
      "Ana Ñandú guardó lo suyo sobre lo que otra persona había guardado en la recepción en curso: lo que dice el cliente, el combustible y los daños.",
    );
    expect(
      text(
        vehicleTrailLine({
          ...at,
          detail: "belongings",
          customer: { name: "Beto Ñ" },
          other: null,
        }),
      ),
    ).toBe(
      "Ana Ñandú guardó lo suyo sobre lo que otra persona había guardado en la recepción en curso: las pertenencias.",
    );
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
        type: "pickup",
      }),
    ).toBe("Toyota Hilux 2019 · Plateado");
    expect(
      vehicleLine({
        make: null,
        model: null,
        year: null,
        color: null,
        type: "motorcycle",
      }),
    ).toBe("Motocicleta");
  });
});
