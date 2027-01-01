import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { momentShown } from "@/lib/corrections";
import { plateShown } from "@/lib/customer-display";
import {
  exportFiles,
  photoFiles,
  type CustomerData,
} from "@/lib/customer-export";
import { zipStream } from "@/server/zip";

// An access request's answer (docs/f2.md, R16, F2-K): the customer's data in words, as JSON and CSV, and their photos.

const at = new Date("2026-12-22T20:30:00Z");
const shop = { name: "Taller Ñ", phone: "2222-3333" };
const reception: CustomerData["receptions"][number] = {
  number: 142,
  status: "received",
  plate: "BTR482",
  no_plate: false,
  type: "automobile",
  customer_name: "Begoña Ñúñez",
  reported: "Suena; al frenar\nen seco",
  odometer_km: 84500,
  odometer_unreadable: false,
  fuel: 2,
  fuel_unreadable: false,
  damage_drawing: "car",
  damages: [{ zone: "hood", kinds: ["dent"], note: "=1+1" }],
  belongings: [{ item: "other", text: "Silla de bebé" }],
  belongings_note: "En la valija",
  photos_none_reason: null,
  received_at: "2026-12-22T15:00:00Z",
  promised_at: "2026-12-24T22:00:00Z",
  accepted_via: "link",
  accepted_by: "Begoña Ñúñez",
  accepted_by_bringer: false,
  accepted_email: "begona@example.com",
  accepted_at: "2026-12-22T16:00:00Z",
  order: null,
  terms_version: "1.1",
  terms_text: "El cliente revisó.",
  notice_version: "1.1",
  voided_at: null,
  void_reason: null,
  photos: [
    {
      slot: "front",
      zone: null,
      caption: null,
      path: "s/r/a/photo.jpg",
      created_at: "2026-12-22T14:50:00Z",
    },
    {
      slot: "extra",
      zone: null,
      caption: "Rayón / tapa",
      path: "s/r/b/photo.jpg",
      created_at: "2026-12-22T14:55:00Z",
    },
  ],
  estimates: [
    {
      estimated_at: "2026-12-23T22:00:00Z",
      created_at: "2026-12-22T15:00:00Z",
    },
    {
      estimated_at: "2026-12-24T22:00:00Z",
      created_at: "2026-12-22T18:00:00Z",
    },
  ],
  corrections: [
    {
      part: "reported",
      before: { reported: "Suena" },
      after: { reported: "Suena; al frenar\nen seco" },
      created_at: "2026-12-22T15:30:00Z",
    },
  ],
};
const data: CustomerData = {
  customer: {
    kind: "person",
    name: "Begoña Ñúñez",
    phone: "+50688124471",
    has_whatsapp: true,
    email: "begona@example.com",
    id_type: "cedula_fisica",
    id_number: "102340567",
    contact_name: null,
    contact_phone: null,
    notes: "Prefiere la tarde",
    created_at: "2026-12-01T15:00:00Z",
  },
  vehicles: [
    {
      plate: "BTR482",
      no_plate: false,
      type: "automobile",
      make: "Toyota",
      model: "Yaris",
      year: 2019,
      color: "red",
      vin: "JTDBR32E720123456",
      fuel: "gasoline",
      engine: "1.5",
      created_at: "2026-12-01T15:00:00Z",
      from_at: "2026-12-01T15:00:00Z",
    },
  ],
  former: [
    {
      plate: "CL123456",
      no_plate: false,
      type: "pickup",
      make: "Isuzu",
      model: null,
      from_at: "2025-03-01T15:00:00Z",
      to_at: "2026-11-30T15:00:00Z",
    },
  ],
  receptions: [reception],
};

const byName = (files: { name: string; text: string }[]) =>
  Object.fromEntries(files.map((f) => [f.name, f.text]));

describe("a customer's data, to hand over", () => {
  it("each visit's work order with its history: who took the vehicle and the reasons, never who of the shop did it, nor who brought it by name (F3-A)", () => {
    const at5 = "2026-12-23T18:00:00Z";
    const event = {
      from_state: null,
      to_state: null,
      delivered_to: null,
      delivered_to_bringer: false,
      reason: null,
      created_at: at5,
    };
    const order = {
      state: "entregado" as const,
      since: at5,
      voided_at: null,
      events: [
        { ...event, action: "created", to_state: "recibido" as const },
        {
          ...event,
          action: "delivered",
          from_state: "recibido" as const,
          to_state: "entregado" as const,
          delivered_to: "=Beto Ñ",
          reason: "Se va; sin terminar",
        },
        {
          ...event,
          action: "delivered",
          from_state: "listo" as const,
          to_state: "entregado" as const,
          delivered_to_bringer: true,
        },
      ],
    };
    const files = byName(
      exportFiles(
        { ...data, receptions: [{ ...reception, order }, reception] },
        { shop, at, missing: [] },
      ),
    );
    const json = JSON.parse(files["datos.json"]).recepciones;
    expect(json[1].orden_de_trabajo).toBeNull();
    expect(json[0].orden_de_trabajo).toEqual({
      orden: "OT-0142",
      estado: "Entregado",
      desde: momentShown(new Date(at5)),
      historial: [
        expect.objectContaining({ que: "Se abrió la orden", a: "Recibido" }),
        {
          que: "Se entregó el vehículo",
          cuando: momentShown(new Date(at5)),
          de: "Recibido",
          a: "Entregado",
          se_lo_llevo: "=Beto Ñ",
          motivo: "Se va; sin terminar",
        },
        expect.objectContaining({ se_lo_llevo: "Quien trajo el vehículo" }),
      ],
    });
    const lines = files["ordenes.csv"].trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^R-0142;OT-0142;Entregado;/);
    // A cell that a spreadsheet would run stays text.
    expect(files["historial-de-ordenes.csv"]).toContain(
      `;Recibido;Entregado;'=Beto Ñ;"Se va; sin terminar"`,
    );
    expect(
      byName(
        exportFiles(
          {
            ...data,
            receptions: [{ ...reception, order: { ...order, voided_at: at5 } }],
          },
          { shop, at, missing: [] },
        ),
      )["ordenes.csv"],
    ).toContain("OT-0142;Anulada;");
  });

  it("the JSON holds each thing in words, with the photos' files", () => {
    const files = byName(exportFiles(data, { shop, at, missing: [] }));
    expect(Object.keys(files).sort()).toEqual([
      "LEAME.txt",
      "cliente.csv",
      "correcciones.csv",
      "datos.json",
      "fechas-estimadas.csv",
      "historial-de-ordenes.csv",
      "ordenes.csv",
      "recepciones.csv",
      "vehiculos-anteriores.csv",
      "vehiculos.csv",
    ]);
    // Each file is explained, and what is left out is said.
    for (const name of Object.keys(files))
      if (name !== "LEAME.txt") expect(files["LEAME.txt"]).toContain(name);
    expect(files["LEAME.txt"]).toContain(
      "No incluye qué persona del taller hizo cada cosa, el registro de cuándo cambiaron sus datos ni los enlaces que se le enviaron.",
    );
    const json = JSON.parse(files["datos.json"]);
    expect(json).toMatchObject({
      taller: { nombre: "Taller Ñ", telefono: "2222-3333" },
      cliente: {
        nombre: "Begoña Ñúñez",
        telefono: "8812-4471",
        correo: "begona@example.com",
        tipo_identificacion: "Cédula física",
        identificacion: "1-0234-0567",
        notas: "Prefiere la tarde",
      },
      vehiculos: [
        {
          placa: "BTR-482",
          tipo: "Automóvil",
          marca: "Toyota",
          color: "Rojo",
          vin: "JTDBR32E720123456",
        },
      ],
      vehiculos_anteriores: [
        {
          placa: plateShown("CL123456", false),
          tipo: "Pickup",
          marca: "Isuzu",
          modelo: null,
          desde: momentShown(new Date("2025-03-01T15:00:00Z")),
          hasta: momentShown(new Date("2026-11-30T15:00:00Z")),
        },
      ],
      recepciones: [
        {
          numero: "R-0142",
          estado: "Recibida",
          placa: "BTR-482",
          reporto: "Suena; al frenar\nen seco",
          pertenencias: "Silla de bebé",
          acepto: "Begoña Ñúñez",
          correo_de_la_aceptacion: "begona@example.com",
          texto_aceptado: "El cliente revisó.",
          version_del_aviso_de_privacidad: "1.1",
          correcciones: [{ que: "Qué reporta el cliente", antes: "Suena" }],
          fechas_estimadas: [
            {
              fecha: momentShown(new Date("2026-12-23T22:00:00Z")),
              anotada: momentShown(new Date("2026-12-22T15:00:00Z")),
            },
            {
              fecha: momentShown(new Date("2026-12-24T22:00:00Z")),
              anotada: momentShown(new Date("2026-12-22T18:00:00Z")),
            },
          ],
          fotos: [
            {
              archivo: "fotos/R-0142/01-frente.jpg",
              que_muestra: "Frente",
              agregada: momentShown(new Date("2026-12-22T14:50:00Z")),
            },
            {
              archivo: "fotos/R-0142/02-rayon-tapa.jpg",
              que_muestra: "Rayón / tapa",
            },
          ],
        },
      ],
    });
    expect(json.recepciones[0].danos).toContain("Capó");
    expect(photoFiles(data).map((p) => p.path)).toEqual([
      "s/r/a/photo.jpg",
      "s/r/b/photo.jpg",
    ]);
  });

  it("a reception keeps its marks of before in their own words, with a damage its part no longer offers", () => {
    const before = {
      ...reception,
      type: "heavy_truck" as const,
      damage_drawing: "truck",
      damages: [
        { zone: "cargo", kind: "other", note: "Lona rota" },
        { zone: "rear", kinds: ["broken"] },
      ],
    };
    const files = byName(
      exportFiles({ ...data, receptions: [before] }, { shop, at, missing: [] }),
    );
    expect(JSON.parse(files["datos.json"]).recepciones[0].danos).toBe(
      "Carga o furgón: otro (Lona rota)\nParte de atrás: quebrado",
    );
  });

  it("a photo that could not be read is said, and its file is not promised", () => {
    const files = byName(
      exportFiles(data, { shop, at, missing: ["s/r/b/photo.jpg"] }),
    );
    expect(files["LEAME.txt"]).toContain("fotos/R-0142/02-rayon-tapa.jpg");
    expect(JSON.parse(files["datos.json"]).recepciones[0].fotos[1]).toEqual({
      archivo: null,
      que_muestra: "Rayón / tapa",
      agregada: momentShown(new Date("2026-12-22T14:55:00Z")),
    });
  });

  it("a reception in progress has no number: its folder is its plate's", () => {
    const draft = {
      ...reception,
      number: null,
      status: "draft" as const,
      received_at: null,
    };
    const names = photoFiles({ ...data, receptions: [draft] }).map(
      (p) => p.name,
    );
    expect(names[0]).toBe("fotos/en-curso-btr482/01-frente.jpg");
  });

  it("the CSV opens in a spreadsheet: quoted where it must be, and no cell runs as a formula", () => {
    const cliente = (notes: string | null) =>
      exportFiles(
        { ...data, customer: { ...data.customer, notes } },
        { shop, at, missing: [] },
      ).find((f) => f.name === "cliente.csv")!.text;
    const [head, row] = cliente('x;y, "ya"').split("\r\n");
    expect(head).toMatch(/^\ufefftipo;nombre;/);
    expect(row).toContain(';"x;y, ""ya""";');
    expect(cliente("uno\ndos")).toContain(';"uno\ndos";');
    expect(cliente(null)).not.toContain("null");
    for (const cell of ["=1+1", "+1 212", "-3", "@x", "\t=1"])
      expect(cliente(cell), cell).toContain(`;'${cell};`);
    // No row, no table: the mark alone.
    expect(
      exportFiles({ ...data, vehicles: [] }, { shop, at, missing: [] }).find(
        (f) => f.name === "vehiculos.csv",
      )!.text,
    ).toBe("\ufeff");
  });
});

describe("the ZIP", () => {
  it("streams each file as it comes, and opens whole", async () => {
    async function* files() {
      yield {
        name: "a.txt",
        bytes: new TextEncoder().encode("Ñandú ".repeat(99)),
      };
      yield { name: "fotos/b.jpg", bytes: new Uint8Array([1, 2, 3]) };
    }
    const zip = new Uint8Array(
      await new Response(zipStream(files())).arrayBuffer(),
    );
    const open = unzipSync(zip);
    expect(strFromU8(open["a.txt"])).toBe("Ñandú ".repeat(99));
    expect([...open["fotos/b.jpg"]]).toEqual([1, 2, 3]);
  });

  it("a file that fails ends the download as failed, never as a whole ZIP", async () => {
    async function* files() {
      yield { name: "a.txt", bytes: new Uint8Array([1]) };
      throw new Error("no more");
    }
    await expect(
      new Response(zipStream(files())).arrayBuffer(),
    ).rejects.toThrow();
  });
});
