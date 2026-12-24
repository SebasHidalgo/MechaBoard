import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { fold, lastYear } from "@/lib/vehicle-form";
import type { Role } from "@/shared/permissions";
import { eraseCustomer } from "./support/erase";
import { teamShop } from "./support/team";
import { drawnNow } from "./support/open-page";
import { mobile, plateOf, serial } from "../support/unique";

// The vehicle screens' actions (F2-E), called directly: each rule the screen shows, the server holds (docs/tenancy.md).

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  scripts: true,
  jar: new Map<string, string>(),
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  requireShopSession: async () => fake.session,
  currentUser: async () => fake.session && { id: fake.session.ctx.profileId },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(fake.scripts ? { "next-action": "test" } : {}),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (name: string, value: string) => fake.jar.set(name, value),
  }),
}));
// Outside Next "use cache" is a plain string: the catalog is read from the database each time.
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  cacheLife: () => {},
}));

const {
  createVehicleAction,
  updateVehicleAction,
  changeOwnerAction,
  checkPlateAction,
  makesAction,
  modelsAction,
} = await import("@/app/(app)/app/vehiculos/actions");
const { createCustomer, customerTrail } =
  await import("@/server/modules/customers/customers");
const { vehicleById, vehicleTrail } =
  await import("@/server/modules/customers/vehicles");
const { carriedAnswer } = await import("@/server/actions/carry");
const { newFormToken } = await import("@/server/actions/once");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
// A plate of its own for each test: BÑ and four digits.
const plate = () => plateOf("BÑ");

const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const form = (fields: Record<string, string>, s = shop) => {
  const f = new FormData();
  f.set("shopId", s.shopId);
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
// An edit form opened now, and what it sends.
const opened = async (fields: Record<string, string>, s = shop) =>
  form({ ...(await drawnNow(fields)), ...fields }, s);
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const customer = async (name: string, s = shop) =>
  (
    await createCustomer(s.ctx.owner, {
      kind: "person",
      name,
      phone: mobile(),
    })
  ).id;
// An automobile unless the test says otherwise: the type is required (F2-E2).
const added = async (fields: Record<string, string>, s = shop) => {
  const thrown = await createVehicleAction(
    form({ type: "automobile", ...fields }, s),
  ).catch((e: unknown) => e);
  const to = landing(thrown);
  expect(to, `refused: ${JSON.stringify(thrown)}`).toMatch(
    /^\/app\/vehiculos\/[0-9a-f-]{36}\?aviso=vehiculo-agregado$/,
  );
  return to.split("/")[3].split("?")[0];
};
const misses = async (text: string) =>
  (
    await owner.query(
      "SELECT make_id, make_other, model_other FROM vehicle_catalog_misses WHERE make_other = $1 OR model_other = $1",
      [text],
    )
  ).rows;

let ana: string;
let beto: string;
beforeAll(async () => {
  shop = await teamShop("Vehículos");
  other = await teamShop("Vehículos vecino");
  ana = await customer("Ana Ñ Vehículos");
  beto = await customer("Beto Ñ Vehículos");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.scripts = true;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("a new vehicle", () => {
  it("a car from the catalog: the plate as typed, the make and model in any case", async () => {
    as("reception");
    const p = plate();
    const id = await added({
      customerId: ana,
      plate: `${p.slice(0, 2).toLowerCase()} ${p.slice(2)}`,
      type: "pickup",
      make: "  toyota ",
      model: "HILUX",
      year: "2019",
      color: "silver",
      vin: "jtfde12345678901k",
      fuel: "diesel",
      engine: " 2.4 L ",
    });
    expect(await vehicleById(shop.ctx.owner, id)).toMatchObject({
      plate: p,
      noPlate: false,
      type: "pickup",
      make: { id: "toyota", name: "Toyota" },
      makeOther: null,
      model: { name: "Hilux" },
      modelOther: null,
      year: 2019,
      color: "silver",
      vin: "JTFDE12345678901K",
      fuel: "diesel",
      engine: "2.4 L",
      owner: { id: ana },
    });
  });

  it("a make without its accent, and a motorcycle's model without its space", async () => {
    as("admin");
    const id = await added({
      customerId: ana,
      plate: plate(),
      make: "citroen",
      model: "",
    });
    expect(await vehicleById(shop.ctx.owner, id)).toMatchObject({
      make: { id: "citroen", name: "Citroën" },
      model: null,
    });
    const moto = await added({
      customerId: ana,
      plate: plate(),
      type: "motorcycle",
      make: "YAMAHA",
      model: "fz 150",
    });
    expect(await vehicleById(shop.ctx.owner, moto)).toMatchObject({
      type: "motorcycle",
      make: { id: "yamaha" },
      model: { name: "FZ150" },
    });
  });

  it("a make not in the catalog is «Otra» and its model «Otro», each kept as a miss", async () => {
    as("reception");
    const make = `Marca Ñandú ${serial()}`;
    const model = `Modelo Ñ ${serial()}`;
    const id = await added({ customerId: ana, plate: plate(), make, model });
    expect(await vehicleById(shop.ctx.owner, id)).toMatchObject({
      type: "automobile",
      make: null,
      makeOther: make,
      model: null,
      modelOther: model,
    });
    expect(await misses(make)).toEqual([
      { make_id: null, make_other: make, model_other: model },
    ]);
    const known = `Hilux Ñ ${serial()}`;
    const second = await added({
      customerId: ana,
      plate: plate(),
      type: "pickup",
      make: "Toyota",
      model: known,
    });
    expect(await vehicleById(shop.ctx.owner, second)).toMatchObject({
      make: { id: "toyota" },
      model: null,
      modelOther: known,
    });
    expect(await misses(known)).toEqual([
      { make_id: "toyota", make_other: null, model_other: known },
    ]);
  });

  it("asks for the type: none sent is said at its field", async () => {
    as("reception");
    expect(
      await createVehicleAction(form({ customerId: ana, plate: plate() })),
    ).toMatchObject({
      ok: false,
      fieldErrors: { type: "Elija el tipo de vehículo." },
    });
  });

  it("each type finds the makes and models it has; another type's is «Otra» or «Otro»", async () => {
    as("reception");
    const moto = await added({
      customerId: ana,
      plate: plate(),
      type: "motorcycle",
      make: "Toyota",
      model: "Hilux",
    });
    expect(await vehicleById(shop.ctx.owner, moto)).toMatchObject({
      make: null,
      makeOther: "Toyota",
      model: null,
      modelOther: "Hilux",
    });
    const car = await added({
      customerId: ana,
      plate: plate(),
      make: "Honda",
      model: "Navi",
    });
    expect(await vehicleById(shop.ctx.owner, car)).toMatchObject({
      make: { id: "honda" },
      model: null,
      modelOther: "Navi",
    });
    const quad = await added({
      customerId: ana,
      plate: plate(),
      type: "quad",
      make: "yamaha",
    });
    expect(await vehicleById(shop.ctx.owner, quad)).toMatchObject({
      type: "quad",
      make: { id: "yamaha" },
    });
  });

  it("says each field's problem at its field", async () => {
    as("reception");
    const answer = await createVehicleAction(
      form({
        customerId: ana,
        plate: "ÑÑÑ",
        type: "avion",
        make: "x".repeat(61),
        model: "y".repeat(61),
        year: "1949",
        color: "fucsia",
        vin: "IOQ",
        fuel: "agua",
        engine: "z".repeat(41),
      }),
    );
    expect(answer).toMatchObject({
      ok: false,
      fieldErrors: {
        plate:
          "Escriba la placa: de 1 a 10 letras y números, con al menos un número.",
        type: "Elija el tipo de vehículo.",
        make: "La marca lleva hasta 60 letras.",
        model: "El modelo lleva hasta 60 letras.",
        year: `El año va de 1950 a ${lastYear()}.`,
        color: "Elija un color de la lista.",
        vin: "El VIN tiene 17 letras y números, sin I, O ni Q.",
        fuel: "Elija un combustible de la lista.",
        engine: "El motor lleva hasta 40 letras.",
      },
    });
    expect(
      await createVehicleAction(
        form({
          customerId: ana,
          plate: plate(),
          type: "automobile",
          model: "Hilux",
        }),
      ),
    ).toMatchObject({
      fieldErrors: {
        model: "Escriba primero la marca: el modelo va con ella.",
      },
    });
    expect(
      await createVehicleAction(
        form({
          customerId: ana,
          plate: "Ñ".repeat(21),
          noPlate: "on",
          type: "automobile",
        }),
      ),
    ).toMatchObject({
      fieldErrors: {
        plate:
          "Escriba la identificación del vehículo: de 1 a 20 letras y números.",
      },
    });
  });

  it("takes every Costa Rican plate under any type: the plate and the type are independent (F2-F4)", async () => {
    as("reception");
    const n = () => serial().slice(-4);
    const plates = [
      `CL-${n()}`,
      `C-${n()}${n()}`.slice(0, 8),
      `MOT-${n()}`,
      `BM-${n()}`,
      `TSJ-${n()}`,
      `SESJ-${n()}`,
      `SJB-${n()}`,
      `AB-${n()}`,
      `CD-${n()}`,
      `R-${n()}`,
      `VH-${n()}`,
      `${n()}${n()}`.slice(0, 6),
      `ZÑQ-${n()}`.slice(0, 7),
    ];
    for (const [i, sent] of plates.entries()) {
      const type = i % 2 ? "motorcycle" : "automobile";
      // A class sent beside the plate by a page from before F2-F4 is no longer read.
      const id = await added({
        customerId: ana,
        plate: sent,
        type,
        plateClass: "MOT",
      });
      expect(await vehicleById(shop.ctx.owner, id)).toMatchObject({
        plate: sent.replace("-", ""),
        type,
      });
    }
  });

  it("refuses a plate already in the shop at the plate, naming the vehicle and its owner", async () => {
    as("reception");
    const p = plate();
    const first = await added({
      customerId: ana,
      plate: p,
      make: "Toyota",
      model: "Rush",
      year: "2020",
      color: "red",
    });
    const answer = await createVehicleAction(
      form({
        customerId: beto,
        plate: `${p.slice(0, 2)}-${p.slice(2)}`,
        type: "automobile",
      }),
    );
    expect(answer).toMatchObject({
      ok: false,
      fieldErrors: {
        plate:
          "Ya existe un vehículo con esta placa: Toyota Rush 2020 · Rojo, de Ana Ñ Vehículos.",
      },
      existing: { field: "plate", id: first },
    });
    // Without a plate the same letters are another identifier; another shop has its own plates.
    await added({ customerId: beto, plate: p, noPlate: "on" });
    as("reception", other);
    const there = await customer("Carla Ñ Vecina", other);
    const thrown = await createVehicleAction(
      form({ customerId: there, plate: p, type: "automobile" }, other),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toMatch(/aviso=vehiculo-agregado$/);
  });

  it("a mechanic adds none: the server refuses", async () => {
    as("mechanic");
    const p = plate();
    expect(
      await createVehicleAction(
        form({ customerId: ana, plate: p, type: "automobile" }),
      ),
    ).toMatchObject({ ok: false, error: "Su rol no permite esta acción." });
    expect(
      (await owner.query("SELECT 1 FROM vehicles WHERE plate = $1", [p]))
        .rowCount,
    ).toBe(0);
  });

  it("another shop's customer, or an erased one, gets no vehicle", async () => {
    as("reception", other);
    fake.scripts = false;
    const thrown = await createVehicleAction(
      form({ customerId: ana, plate: plate(), type: "automobile" }, other),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toBe("/app/clientes?aviso=cliente-no-esta");
    fake.scripts = true;
    const gone = await customer("Dora Ñ Borrada");
    await eraseCustomer(shop.ctx.owner, gone);
    as("reception");
    expect(
      await createVehicleAction(
        form({ customerId: gone, plate: plate(), type: "automobile" }),
      ),
    ).toMatchObject({
      ok: false,
      error: "Ese cliente fue borrado: no se le agregan vehículos.",
    });
  });

  it("before the scripts, a refusal lands on the form with its codes, never a value", async () => {
    as("reception");
    const p = plate();
    await added({ customerId: ana, plate: p });
    fake.scripts = false;
    const thrown = await createVehicleAction(
      form({
        customerId: beto,
        plate: p,
        type: "automobile",
        engine: "Motor Ñ secreto",
      }),
    ).catch((e: unknown) => e);
    const to = landing(thrown);
    expect(to).toMatch(
      new RegExp(`^/app/clientes/${beto}/vehiculos/nuevo\\?respuesta=[\\w-]+$`),
    );
    const sealed = [...fake.jar.values()].join();
    for (const typed of [p, "Motor Ñ secreto"])
      expect(`${to}${sealed}`).not.toContain(typed);
    expect(
      await carriedAnswer(
        Object.fromEntries(new URL(to, "http://x").searchParams),
      ),
    ).toMatchObject({
      carried: true,
      fieldErrors: { plate: expect.stringContaining("Ya existe") },
    });
  });
});

describe("editing a vehicle", () => {
  it("saves the whole form, the plate included; a plate taken is refused", async () => {
    as("reception");
    const taken = plate();
    await added({ customerId: beto, plate: taken });
    const id = await added({
      customerId: ana,
      plate: plate(),
      make: "Honda",
      model: "Civic",
      year: "2015",
    });
    expect(
      await updateVehicleAction(
        await opened({ vehicleId: id, plate: taken, type: "automobile" }),
      ),
    ).toMatchObject({
      ok: false,
      fieldErrors: { plate: expect.stringContaining("Ya existe") },
    });
    const fresh = plate();
    const thrown = await updateVehicleAction(
      await opened({
        vehicleId: id,
        plate: fresh,
        type: "suv",
        make: "honda",
        model: "cr-v",
        year: "2016",
        color: "blue",
      }),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toBe(
      `/app/vehiculos/${id}?aviso=vehiculo-guardado`,
    );
    expect(await vehicleById(shop.ctx.owner, id)).toMatchObject({
      plate: fresh,
      type: "suv",
      model: { name: "CR-V" },
      year: 2016,
      color: "blue",
    });
    const trail = await vehicleTrail(shop.ctx.owner, id);
    expect(trail.events[0]).toMatchObject({
      action: "vehicle.updated",
      detail: "plate,kind,model,year,color",
    });
  });

  it("a vehicle no longer in the shop lands on Clientes with its notice", async () => {
    as("reception");
    fake.scripts = false;
    const thrown = await updateVehicleAction(
      await opened({
        vehicleId: randomUUID(),
        plate: plate(),
        type: "automobile",
      }),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toBe("/app/clientes?aviso=vehiculo-no-esta");
  });

  it("another shop's vehicle is no longer in the shop, even sent with this shop's own plate", async () => {
    as("reception", other);
    const theirs = await added(
      { customerId: await customer("Ñ Vecina", other), plate: plate() },
      other,
    );
    as("reception");
    const ours = plate();
    await added({ customerId: ana, plate: ours });
    expect(
      await updateVehicleAction(
        await opened({ vehicleId: theirs, plate: ours, type: "automobile" }),
      ),
    ).toMatchObject({
      ok: false,
      error: "Ese vehículo ya no está en el taller.",
      fieldErrors: { vehiculo: "Ese vehículo ya no está en el taller." },
    });
  });
});

describe("the plate's live check", () => {
  it("names the vehicle that has it in this shop; not the one being edited, not another shop's", async () => {
    as("reception");
    const p = plate();
    const id = await added({
      customerId: ana,
      plate: p,
      make: "Toyota",
      model: "Corolla",
    });
    const check = (fields: Record<string, string>, s = shop) =>
      checkPlateAction(form(fields, s));
    expect(await check({ plate: p.toLowerCase() })).toEqual({
      ok: true,
      data: {
        existing: {
          field: "plate",
          id,
          name: "Toyota Corolla, de Ana Ñ Vehículos",
        },
      },
    });
    expect(await check({ plate: p, vehicleId: id })).toEqual({
      ok: true,
      data: null,
    });
    expect(await check({ plate: p, noPlate: "on" })).toEqual({
      ok: true,
      data: null,
    });
    as("reception", other);
    expect(await check({ plate: p }, other)).toEqual({ ok: true, data: null });
    as("mechanic");
    expect(await check({ plate: p })).toMatchObject({ ok: false });
  });
});

describe("changing the owner", () => {
  it("moves the vehicle, and both trails get their line, each naming the other", async () => {
    as("reception");
    const old = await customer("Elena Ñ Antes");
    const next = await customer("Fabio Ñ Después");
    const id = await added({ customerId: old, plate: plate() });
    const thrown = await changeOwnerAction(
      await opened({ vehicleId: id, ownerId: next }),
    ).catch((e: unknown) => e);
    expect(landing(thrown)).toBe(`/app/vehiculos/${id}?aviso=dueno-cambiado`);
    const v = await vehicleById(shop.ctx.owner, id);
    expect(v?.owner).toMatchObject({ id: next, name: "Fabio Ñ Después" });
    expect(v?.owners.map((o) => [o.customer.id, o.toAt === null])).toEqual([
      [next, true],
      [old, false],
    ]);
    const before = await customerTrail(shop.ctx.owner, old);
    expect(before.events[0]).toMatchObject({
      action: "vehicle.owner_left",
      other: { id: next, name: "Fabio Ñ Después" },
    });
    const after = await customerTrail(shop.ctx.owner, next);
    expect(after.events[0]).toMatchObject({
      action: "vehicle.owner_changed",
      other: { id: old, name: "Elena Ñ Antes" },
    });
    // The vehicle's own history shows the change once.
    const own = await vehicleTrail(shop.ctx.owner, id);
    expect(own.events.map((e) => e.action)).toEqual([
      "vehicle.owner_changed",
      "vehicle.created",
    ]);
  });

  it("sent twice with its page's token, the second answers as the first did, not «ya es el dueño»", async () => {
    as("reception");
    const old = await customer("Iris Ñ Antes");
    const next = await customer("Jaime Ñ Después");
    const id = await added({ customerId: old, plate: plate() });
    // The same form sent twice.
    const once = await opened({
      vehicleId: id,
      ownerId: next,
      formToken: newFormToken(),
    });
    const sent = () => changeOwnerAction(once).catch((e: unknown) => e);
    expect(landing(await sent())).toBe(
      `/app/vehiculos/${id}?aviso=dueno-cambiado`,
    );
    expect(landing(await sent())).toBe(
      `/app/vehiculos/${id}?aviso=dueno-cambiado`,
    );
    const trail = await customerTrail(shop.ctx.owner, next);
    expect(
      trail.events.filter((e) => e.action === "vehicle.owner_changed"),
    ).toHaveLength(1);
  });

  it("from a reception's step 2, goes back to it; any other way back is ignored", async () => {
    as("reception");
    const id = await added({ customerId: ana, plate: plate() });
    const step =
      "/app/recibir?recepcion=0b9c6a3e-5f1d-4c2b-8a7e-2d4f6b8c0e1a&paso=2";
    const change = async (ownerId: string, volver: string) =>
      changeOwnerAction(await opened({ vehicleId: id, ownerId, volver })).catch(
        (e: unknown) => e,
      );
    expect(landing(await change(beto, step))).toBe(
      `${step}&aviso=dueno-cambiado`,
    );
    expect(landing(await change(ana, "https://example.com/x"))).toBe(
      `/app/vehiculos/${id}?aviso=dueno-cambiado`,
    );
    fake.scripts = false;
    const refused = await change(ana, step);
    fake.scripts = true;
    // The choice comes back to step 2's own owner change, so its card and its problem show again (F2-F4).
    expect(landing(refused)).toMatch(
      `${step}&cambiar=1&dueno=${ana}&respuesta=`,
    );
  });

  it("refuses the same owner, an erased customer and another shop's, at the choice", async () => {
    as("reception");
    const id = await added({ customerId: ana, plate: plate() });
    const change = async (ownerId: string) =>
      changeOwnerAction(await opened({ vehicleId: id, ownerId }));
    expect(await change(ana)).toMatchObject({
      fieldErrors: { ownerId: "Ese cliente ya es el dueño." },
    });
    const gone = await customer("Gina Ñ Borrada");
    await eraseCustomer(shop.ctx.owner, gone);
    expect(await change(gone)).toMatchObject({
      fieldErrors: {
        ownerId: "Ese cliente fue borrado: no puede quedar como dueño.",
      },
    });
    const there = await customer("Hugo Ñ Vecino", other);
    expect(await change(there)).toMatchObject({
      fieldErrors: { ownerId: "Ese cliente ya no está en el taller." },
    });
    expect(await change("")).toMatchObject({
      fieldErrors: { ownerId: "Elija el cliente que queda como dueño." },
    });
    as("mechanic");
    expect(await change(beto)).toMatchObject({
      ok: false,
      error: "Su rol no permite esta acción.",
    });
    expect((await vehicleById(shop.ctx.owner, id))?.owner.id).toBe(ana);
  });
});

describe("the catalog", () => {
  it("any member reads a type's makes and a make's models of that type, a mechanic too; an unknown make has none", async () => {
    as("mechanic");
    const makes = await makesAction(form({ type: "pickup" }));
    const names = makes.ok ? makes.data.makes.map((m) => m.name) : [];
    expect(names).toContain("Toyota");
    expect(names).not.toContain("BMW");
    const models = await modelsAction(
      form({ makeId: "toyota", type: "pickup" }),
    );
    expect(models.ok && models.data).toEqual(
      expect.arrayContaining([{ id: "toyota-hilux", name: "Hilux" }]),
    );
    expect(models.ok && models.data.map((m) => m.name)).not.toContain(
      "Corolla",
    );
    expect(
      await modelsAction(form({ makeId: "no-existe", type: "pickup" })),
    ).toEqual({ ok: true, data: [] });
    expect(await makesAction(form({ type: "avion" }))).toMatchObject({
      ok: false,
    });
  });

  it("gives a type's makes this shop uses most for it first, then the rest by name", async () => {
    as("reception");
    const ana = await customer("Ana Ñ Paneles");
    for (const [make, model] of [
      ["nissan", "Urvan"],
      ["nissan", "Urvan"],
      ["toyota", "Hiace"],
    ])
      await added({
        customerId: ana,
        plate: plate(),
        type: "van",
        make,
        model,
      });
    const answer = await makesAction(form({ type: "van" }));
    expect(answer.ok && answer.data).toMatchObject({ type: "van", lead: 2 });
    const names = answer.ok ? answer.data.makes.map((m) => m.name) : [];
    expect(names.slice(0, 2)).toEqual(["Nissan", "Toyota"]);
    const rest = names.slice(2);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, "es")));
    expect(rest).not.toContain("Nissan");
    expect(rest).not.toContain("Toyota");
    as("reception", other);
    const elsewhere = await makesAction(form({ type: "van" }, other));
    expect(elsewhere.ok && elsewhere.data.lead).toBe(0);
  });

  it("keeps its names apart once folded, so a typed name finds one make and one model", async () => {
    const makes = (await owner.query("SELECT id, name FROM vehicle_makes"))
      .rows as { id: string; name: string }[];
    expect(new Set(makes.map((m) => fold(m.name))).size).toBe(makes.length);
    const models = (
      await owner.query("SELECT make_id, name FROM vehicle_models")
    ).rows as { make_id: string; name: string }[];
    expect(
      new Set(models.map((m) => `${m.make_id}:${fold(m.name)}`)).size,
    ).toBe(models.length);
  });
});

describe("the vehicle's history", () => {
  it("is for owners and administrators", async () => {
    const id = (
      await owner.query("SELECT id FROM vehicles WHERE shop_id = $1 LIMIT 1", [
        shop.shopId,
      ])
    ).rows[0].id as string;
    await expect(vehicleTrail(shop.ctx.admin, id)).resolves.toMatchObject({
      page: 1,
    });
    await expect(vehicleTrail(shop.ctx.reception, id)).rejects.toThrow();
    await expect(vehicleTrail(shop.ctx.mechanic, id)).rejects.toThrow();
  });
});
