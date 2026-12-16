import { randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { DuplicateCustomerError, DuplicatePlateError } from "@/server/db";
import {
  createCustomer,
  customerById,
  customerTrail,
  eraseCustomer,
  updateCustomer,
} from "@/server/modules/customers/customers";
import {
  changeVehicleOwner,
  createVehicle,
  updateVehicle,
  vehicleById,
} from "@/server/modules/customers/vehicles";
import { ForbiddenError, type Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";

// R12 for customers and vehicles (docs/f2.md): each role through the server, then the same through SQL as app_user.

const ROLES: Role[] = ["owner", "admin", "reception", "mechanic"];
const WRITERS: Role[] = ["owner", "admin", "reception"];
let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
let known: { id: string; phone: string; id_number: string };
let vehicle: string;

const mobile = () => `8${String(randomInt(10_000_000)).padStart(7, "0")}`;
const fisica = () => `1${String(randomInt(100_000_000)).padStart(8, "0")}`;
const juridica = () => `3101${String(randomInt(1_000_000)).padStart(6, "0")}`;
const plate = () => `RR${randomInt(10_000_000)}`;
const sqlAs = (role: Role, sql: string, params: unknown[] = []) =>
  as(
    "app_user",
    { person: shop.ctx[role].profileId, shop: shop.shopId },
    sql,
    params,
  );
const refusedBy = (p: Promise<unknown>) =>
  p.then(
    () => "ran",
    (e: Error) => e.name,
  );

beforeAll(async () => {
  shop = await teamShop("R12");
  other = await teamShop("R12 vecino");
  const phone = mobile();
  const id_number = fisica();
  const { id } = await createCustomer(shop.ctx.owner, {
    kind: "person",
    name: "Begoña Núñez",
    phone,
    hasWhatsapp: true,
    email: "begona@example.com",
    idType: "cedula_fisica",
    idNumber: id_number,
    notes: "Prefiere WhatsApp",
  });
  known = { id, phone: `+506${phone}`, id_number };
  vehicle = (
    await createVehicle(shop.ctx.owner, {
      customerId: id,
      plate: plate(),
      type: "automobile",
    })
  ).id;
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
});

describe("through the server", () => {
  it.each(ROLES)("%s reads the customer's name and kind", async (role) => {
    const c = await customerById(shop.ctx[role], known.id);
    expect(c).toMatchObject({
      id: known.id,
      kind: "person",
      name: "Begoña Núñez",
      hasWhatsapp: true,
    });
  });

  it("owners and admins read the contacts and the whole identification", async () => {
    for (const role of ["owner", "admin"] as const)
      expect((await customerById(shop.ctx[role], known.id))?.contacts).toEqual({
        phone: known.phone,
        email: "begona@example.com",
        idType: "cedula_fisica",
        idNumber: known.id_number,
        idLast4: known.id_number.slice(-4),
        contactName: null,
        contactPhone: null,
        notes: "Prefiere WhatsApp",
      });
  });

  it("reception reads the contacts and the identification's last four only", async () => {
    const c = await customerById(shop.ctx.reception, known.id);
    expect(c?.contacts).toMatchObject({
      phone: known.phone,
      idType: "cedula_fisica",
      idNumber: null,
      idLast4: known.id_number.slice(-4),
    });
  });

  it("an edit that leaves the identification out keeps it: reception never holds the whole number", async () => {
    const fisicaNumber = fisica();
    const juridicaNumber = juridica();
    const p = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Persona con cédula",
      phone: mobile(),
      idType: "cedula_fisica",
      idNumber: fisicaNumber,
    });
    const c = await createCustomer(shop.ctx.owner, {
      kind: "company",
      name: "Transportes Ñandú S.A.",
      phone: mobile(),
      idType: "cedula_juridica",
      idNumber: juridicaNumber,
    });
    await updateCustomer(shop.ctx.reception, p.id, {
      kind: "person",
      name: "Persona editada",
      phone: mobile(),
    });
    await updateCustomer(shop.ctx.reception, c.id, {
      kind: "company",
      name: "Transportes Ñandú",
      phone: mobile(),
    });
    expect((await customerById(shop.ctx.owner, p.id))?.contacts).toMatchObject({
      idType: "cedula_fisica",
      idNumber: fisicaNumber,
    });
    expect((await customerById(shop.ctx.owner, c.id))?.contacts).toMatchObject({
      idType: "cedula_juridica",
      idNumber: juridicaNumber,
    });
    await updateCustomer(shop.ctx.reception, p.id, {
      kind: "person",
      name: "Persona sin cédula",
      phone: mobile(),
      idType: null,
      idNumber: null,
    });
    expect((await customerById(shop.ctx.owner, p.id))?.contacts).toMatchObject({
      idType: null,
      idNumber: null,
    });
  });

  it("an edit that sends one identification field without the other is refused, and the identification stays", async () => {
    const number = fisica();
    const p = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Persona a medias",
      phone: mobile(),
      idType: "cedula_fisica",
      idNumber: number,
    });
    for (const half of [{ idNumber: "" }, { idType: null }] as const) {
      const e = await updateCustomer(shop.ctx.reception, p.id, {
        kind: "person",
        name: "Persona a medias",
        phone: mobile(),
        ...half,
      }).catch((e: unknown) => e);
      expect(e).toBeInstanceOf(ZodError);
      expect((e as ZodError).issues.map((i) => i.path)).toEqual([["idNumber"]]);
    }
    expect((await customerById(shop.ctx.owner, p.id))?.contacts).toMatchObject({
      idType: "cedula_fisica",
      idNumber: number,
    });
  });

  it("a kind the kept identification does not fit is refused at the field", async () => {
    const p = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Persona que no es empresa",
      phone: mobile(),
      idType: "cedula_fisica",
      idNumber: fisica(),
    });
    const e = await updateCustomer(shop.ctx.reception, p.id, {
      kind: "company",
      name: "Ahora empresa",
      phone: mobile(),
    }).catch((e: unknown) => e);
    expect(e).toBeInstanceOf(ZodError);
    expect((e as ZodError).issues.map((i) => i.path)).toEqual([["idType"]]);
  });

  it("a make or model the catalog lacks, or another make's model, is refused at its field", async () => {
    const ctx = shop.ctx.reception;
    const paths = (p: Promise<unknown>) =>
      p.then(
        () => [],
        (e: unknown) =>
          e instanceof ZodError ? e.issues.map((i) => i.path) : e,
      );
    const customerId = known.id;
    expect(
      await paths(
        createVehicle(ctx, {
          customerId,
          plate: plate(),
          type: "automobile",
          makeId: "zz-no-hay",
        }),
      ),
    ).toEqual([["makeId"]]);
    expect(
      await paths(
        createVehicle(ctx, {
          customerId,
          plate: plate(),
          type: "automobile",
          makeId: "toyota",
          modelId: "honda-xr150l",
        }),
      ),
    ).toEqual([["modelId"]]);
    expect(
      await paths(
        updateVehicle(ctx, vehicle, {
          plate: plate(),
          type: "automobile",
          makeId: "toyota",
          modelId: "toyota-no-hay",
        }),
      ),
    ).toEqual([["modelId"]]);
  });

  it("a catalog make or model of another type is refused at its field, as a page left open before a catalog load would send it (F2-G3)", async () => {
    const ctx = shop.ctx.reception;
    const paths = (p: Promise<unknown>) =>
      p.then(
        () => [],
        (e: unknown) =>
          e instanceof ZodError ? e.issues.map((i) => i.path) : e,
      );
    const customerId = known.id;
    expect(
      await paths(
        createVehicle(ctx, {
          customerId,
          plate: plate(),
          type: "pickup",
          makeId: "bmw",
        }),
      ),
    ).toEqual([["makeId"]]);
    expect(
      await paths(
        createVehicle(ctx, {
          customerId,
          plate: plate(),
          type: "pickup",
          makeId: "toyota",
          modelId: "toyota-corolla",
        }),
      ),
    ).toEqual([["modelId"]]);
    expect(
      await paths(
        updateVehicle(ctx, vehicle, {
          plate: plate(),
          type: "van",
          makeId: "toyota",
          modelId: "toyota-hilux",
        }),
      ),
    ).toEqual([["modelId"]]);
    const hiace = await createVehicle(ctx, {
      customerId,
      plate: plate(),
      type: "microbus",
      makeId: "toyota",
      modelId: "toyota-hiace",
    });
    expect(hiace.id).toEqual(expect.any(String));
  });

  it("a mechanic reads only the name: no contact at all", async () => {
    expect(
      (await customerById(shop.ctx.mechanic, known.id))?.contacts,
    ).toBeNull();
  });

  it.each(WRITERS)(
    "%s creates and edits customers and vehicles, and changes an owner",
    async (role) => {
      const ctx = shop.ctx[role];
      const { id } = await createCustomer(ctx, {
        kind: "person",
        name: `Cliente de ${role}`,
        phone: mobile(),
      });
      await updateCustomer(ctx, id, {
        kind: "person",
        name: `Cliente de ${role} editado`,
        phone: mobile(),
        notes: "Editado",
      });
      const v = await createVehicle(ctx, {
        customerId: id,
        plate: plate(),
        type: "automobile",
      });
      await updateVehicle(ctx, v.id, {
        plate: plate(),
        year: 2018,
        type: "pickup",
      });
      await changeVehicleOwner(ctx, v.id, known.id);
      const read = await vehicleById(ctx, v.id);
      expect(read).toMatchObject({
        year: 2018,
        type: "pickup",
        owner: { id: known.id, name: "Begoña Núñez" },
      });
      expect(read?.owners.map((o) => [o.customer.id, o.toAt === null])).toEqual(
        [
          [known.id, true],
          [id, false],
        ],
      );
    },
  );

  it("a mechanic creates, edits and moves nothing", async () => {
    const ctx = shop.ctx.mechanic;
    expect(
      await refusedBy(
        createCustomer(ctx, { kind: "person", name: "No", phone: mobile() }),
      ),
    ).toBe("ForbiddenError");
    expect(
      await refusedBy(
        updateCustomer(ctx, known.id, {
          kind: "person",
          name: "No",
          phone: mobile(),
        }),
      ),
    ).toBe("ForbiddenError");
    expect(
      await refusedBy(
        createVehicle(ctx, {
          customerId: known.id,
          plate: plate(),
          type: "automobile",
        }),
      ),
    ).toBe("ForbiddenError");
    expect(
      await refusedBy(
        updateVehicle(ctx, vehicle, { plate: plate(), type: "automobile" }),
      ),
    ).toBe("ForbiddenError");
    expect(await refusedBy(changeVehicleOwner(ctx, vehicle, known.id))).toBe(
      "ForbiddenError",
    );
  });

  it("a mechanic still reads the vehicle and its owner's name", async () => {
    expect(await vehicleById(shop.ctx.mechanic, vehicle)).toMatchObject({
      id: vehicle,
      owner: { id: known.id, name: "Begoña Núñez" },
    });
  });

  it("owners and admins read a customer's trail, oldest last; reception and mechanics are refused", async () => {
    for (const role of ["owner", "admin"] as const) {
      const { events: trail } = await customerTrail(shop.ctx[role], known.id);
      expect(trail.at(-1)).toEqual({
        id: expect.any(String),
        action: "customer.created",
        detail: null,
        vehicleId: null,
        vehicle: null,
        other: null,
        reception: null,
        createdAt: expect.any(Date),
        actorId: shop.ctx.owner.profileId,
        actorName: "Ñ owner R12",
      });
      expect(trail.map((e) => e.action)).toContain("vehicle.created");
    }
    for (const role of ["reception", "mechanic"] as const)
      await expect(
        customerTrail(shop.ctx[role], known.id),
      ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await customerTrail(other.ctx.owner, known.id)).toEqual({
      events: [],
      page: 1,
      pages: 1,
    });
  });

  it("only an owner erases a customer", async () => {
    const { id } = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Por borrar",
      phone: mobile(),
    });
    for (const role of ["admin", "reception", "mechanic"] as const)
      await expect(eraseCustomer(shop.ctx[role], id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    await eraseCustomer(shop.ctx.owner, id);
    expect(await customerById(shop.ctx.owner, id)).toMatchObject({
      name: null,
      erasedAt: expect.any(Date),
      contacts: null,
    });
    const ctx = shop.ctx.reception;
    expect(
      await refusedBy(
        updateCustomer(ctx, id, {
          kind: "person",
          name: "Vuelve",
          phone: mobile(),
        }),
      ),
    ).toBe("CustomerErasedError");
    expect(
      await refusedBy(
        createVehicle(ctx, {
          customerId: id,
          plate: plate(),
          type: "automobile",
        }),
      ),
    ).toBe("CustomerErasedError");
    expect(await refusedBy(changeVehicleOwner(ctx, vehicle, id))).toBe(
      "CustomerErasedError",
    );
  });

  it("a repeated phone is refused with the customer who has it (R2: «Usar ese cliente»)", async () => {
    const e = await createCustomer(shop.ctx.reception, {
      kind: "person",
      name: "Otra Begoña",
      phone: known.phone,
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DuplicateCustomerError);
    expect(e).toMatchObject({
      field: "phone",
      existing: { id: known.id, name: "Begoña Núñez" },
    });
  });

  it("a repeated identification is refused the same way", async () => {
    const e = await createCustomer(shop.ctx.admin, {
      kind: "person",
      name: "Otra Begoña",
      phone: mobile(),
      idType: "cedula_fisica",
      idNumber: known.id_number,
    }).catch((x: unknown) => x);
    expect(e).toMatchObject({
      field: "idNumber",
      existing: { id: known.id, name: "Begoña Núñez" },
    });
  });

  it("a repeated plate is refused with the vehicle that has it", async () => {
    const p = plate();
    const first = await createVehicle(shop.ctx.owner, {
      customerId: known.id,
      plate: p,
      type: "automobile",
    });
    const e = await createVehicle(shop.ctx.reception, {
      customerId: known.id,
      plate: p.toLowerCase(),
      type: "automobile",
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DuplicatePlateError);
    expect(e).toMatchObject({ existing: first.id });
  });

  it("another shop's customer and vehicle are not there", async () => {
    const ctx = other.ctx.owner;
    expect(await customerById(ctx, known.id)).toBeNull();
    expect(await vehicleById(ctx, vehicle)).toBeNull();
    expect(
      await refusedBy(
        updateCustomer(ctx, known.id, {
          kind: "person",
          name: "Mía",
          phone: mobile(),
        }),
      ),
    ).toBe("NotFoundError");
    expect(await refusedBy(changeVehicleOwner(ctx, vehicle, known.id))).toBe(
      "NotFoundError",
    );
    expect(
      await refusedBy(
        updateVehicle(ctx, vehicle, {
          plate: plate(),
          type: "automobile",
          year: 2001,
        }),
      ),
    ).toBe("NotFoundError");
    expect(await refusedBy(eraseCustomer(ctx, known.id))).toBe("NotFoundError");
  });

  it("a shop's vehicle never goes to another shop's customer", async () => {
    const ctx = other.ctx.owner;
    const mine = await createCustomer(ctx, {
      kind: "person",
      name: "Cliente del vecino",
      phone: mobile(),
    });
    const v = await createVehicle(ctx, {
      customerId: mine.id,
      plate: plate(),
      type: "automobile",
    });
    expect(
      await refusedBy(
        createVehicle(ctx, {
          customerId: known.id,
          plate: plate(),
          type: "automobile",
        }),
      ),
    ).toBe("NotFoundError");
    expect(await refusedBy(changeVehicleOwner(ctx, v.id, known.id))).toBe(
      "NotFoundError",
    );
    expect((await vehicleById(ctx, v.id))?.owner.id).toBe(mine.id);
  });
});

describe("the same through SQL as app_user: the database holds it alone", () => {
  it.each(ROLES)("%s reads names but never a contact column", async (role) => {
    expect(
      await sqlAs(role, "SELECT name FROM customers WHERE id = $1", [known.id]),
    ).toEqual([{ name: "Begoña Núñez" }]);
    for (const col of [
      "phone",
      "email",
      "id_type",
      "id_number",
      "contact_name",
      "contact_phone",
      "notes",
    ])
      expect(
        await sqlAs(role, `SELECT ${col} FROM customers WHERE id = $1`, [
          known.id,
        ]),
      ).toBe("42501");
  });

  it("app.customer_contacts() answers by role and refuses a mechanic", async () => {
    const ask = (role: Role) =>
      sqlAs(
        role,
        "SELECT phone, id_number, id_last4 FROM app.customer_contacts(ARRAY[$1]::uuid[])",
        [known.id],
      );
    const whole = {
      phone: known.phone,
      id_number: known.id_number,
      id_last4: known.id_number.slice(-4),
    };
    expect(await ask("owner")).toEqual([whole]);
    expect(await ask("admin")).toEqual([whole]);
    expect(await ask("reception")).toEqual([{ ...whole, id_number: null }]);
    expect(await ask("mechanic")).toBe("MB030");
  });

  it("reception sees at most the last 4 characters, and never fewer than 5 hidden", async () => {
    const ids: Record<string, string> = {};
    const passports = [
      "X7Q",
      "A1B2",
      "C3D4E",
      "F5G6H7",
      "J8K9L1M2",
      "N3P4Q5R6S",
    ];
    for (const passport of passports) {
      const { id } = await createCustomer(shop.ctx.owner, {
        kind: "person",
        name: `Pasaporte ${passport}`,
        phone: mobile(),
        idType: "passport",
        idNumber: passport,
      });
      ids[passport] = id;
    }
    const last4 = async (role: Role, passport: string) =>
      (
        (await sqlAs(
          role,
          "SELECT id_last4 FROM app.customer_contacts(ARRAY[$1]::uuid[])",
          [ids[passport]],
        )) as { id_last4: string | null }[]
      )[0].id_last4;
    expect(await last4("reception", "X7Q")).toBeNull();
    expect(await last4("reception", "A1B2")).toBeNull();
    expect(await last4("reception", "C3D4E")).toBeNull();
    expect(await last4("reception", "F5G6H7")).toBe("7");
    expect(await last4("reception", "J8K9L1M2")).toBe("1M2");
    expect(await last4("reception", "N3P4Q5R6S")).toBe("5R6S");
    expect(
      (await customerById(shop.ctx.reception, ids.A1B2))?.contacts,
    ).toMatchObject({ idType: "passport", idNumber: null, idLast4: null });
    expect(
      (await customerById(shop.ctx.owner, ids.A1B2))?.contacts,
    ).toMatchObject({ idNumber: "A1B2" });
  });

  it("app.customer_conflicts() names who has a phone, and refuses a mechanic", async () => {
    const ask = (role: Role) =>
      sqlAs(
        role,
        "SELECT field, customer, name FROM app.customer_conflicts($1, NULL, NULL, NULL)",
        [known.phone],
      );
    expect(await ask("reception")).toEqual([
      { field: "phone", customer: known.id, name: "Begoña Núñez" },
    ]);
    expect(await ask("mechanic")).toBe("MB030");
  });

  it.each(WRITERS)("%s writes customers and vehicles", async (role) => {
    const made = await sqlAs(
      role,
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Por SQL', $2) RETURNING id",
      [shop.shopId, mobile()],
    );
    const id = (made as { id: string }[])[0].id;
    expect(
      await sqlAs(
        role,
        "UPDATE customers SET name = 'Por SQL 2' WHERE id = $1 RETURNING id",
        [id],
      ),
    ).toHaveLength(1);
    const v = await sqlAs(
      role,
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, id, plate()],
    );
    expect(
      await sqlAs(
        role,
        "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
        [(v as { id: string }[])[0].id, known.id],
      ),
    ).toHaveLength(1);
  });

  it("a mechanic writes neither", async () => {
    expect(
      await sqlAs(
        "mechanic",
        "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'No', $2)",
        [shop.shopId, mobile()],
      ),
    ).toBe("42501");
    expect(
      await sqlAs(
        "mechanic",
        "UPDATE customers SET name = 'No' WHERE id = $1 RETURNING id",
        [known.id],
      ),
    ).toEqual([]);
    expect(
      await sqlAs(
        "mechanic",
        "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile')",
        [shop.shopId, known.id, plate()],
      ),
    ).toBe("42501");
    expect(
      await sqlAs(
        "mechanic",
        "UPDATE vehicles SET year = 2001 WHERE id = $1 RETURNING id",
        [vehicle],
      ),
    ).toEqual([]);
    expect(
      await sqlAs("mechanic", "SELECT id FROM vehicles WHERE id = $1", [
        vehicle,
      ]),
    ).toEqual([{ id: vehicle }]);
  });

  it("only an owner erases; nobody deletes a row", async () => {
    const made = await sqlAs(
      "owner",
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Borrar SQL', $2) RETURNING id",
      [shop.shopId, mobile()],
    );
    const id = (made as { id: string }[])[0].id;
    const erase =
      "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id";
    expect(await sqlAs("admin", erase, [id])).toBe("MB028");
    expect(await sqlAs("reception", erase, [id])).toBe("MB028");
    expect(await sqlAs("mechanic", erase, [id])).toEqual([]);
    for (const role of ROLES)
      expect(
        await sqlAs(role, "DELETE FROM customers WHERE id = $1", [id]),
      ).toBe("42501");
    expect(await sqlAs("owner", erase, [id])).toHaveLength(1);
    expect(
      await sqlAs("owner", "SELECT * FROM app.customer_contacts($1::uuid[])", [
        [id],
      ]),
    ).toEqual([]);
  });

  it("owners and admins read the trail; reception and mechanics see none of it", async () => {
    const trail = (role: Role) =>
      sqlAs(role, "SELECT action FROM customer_events WHERE customer_id = $1", [
        known.id,
      ]);
    expect(await trail("owner")).not.toHaveLength(0);
    expect(await trail("admin")).not.toHaveLength(0);
    expect(await trail("reception")).toEqual([]);
    expect(await trail("mechanic")).toEqual([]);
  });

  it.each(ROLES)("%s reads a vehicle's owners", async (role) => {
    expect(
      await sqlAs(
        role,
        "SELECT customer_id FROM vehicle_owners WHERE vehicle_id = $1 AND to_at IS NULL",
        [vehicle],
      ),
    ).toEqual([{ customer_id: known.id }]);
  });
});
