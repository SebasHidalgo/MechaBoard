import { randomInt } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createCustomer,
  customerTrail,
  eraseCustomer,
  updateCustomer,
} from "@/server/modules/customers/customers";
import { customerList } from "@/server/modules/customers/list";
import { createVehicle, vehiclesOf } from "@/server/modules/customers/vehicles";
import { ForbiddenError } from "@/shared/permissions";
import { teamShop } from "./support/team";

// What the customer screens read (F2-D, docs/f2.md): the list, the search's rows, the vehicles and the trail's pages.

let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
const mobile = () => `8${String(randomInt(10_000_000)).padStart(7, "0")}`;
const tag = randomInt(1000, 9999);
const plate = (n: number) => `LÑ${tag}${n}`;
let zuniga: string;
let acme: string;

beforeAll(async () => {
  shop = await teamShop("Clientes");
  other = await teamShop("Clientes vecino");
  const owner = shop.ctx.owner;
  zuniga = (
    await createCustomer(owner, {
      kind: "person",
      name: "Zúñiga Mora",
      phone: mobile(),
      hasWhatsapp: true,
    })
  ).id;
  acme = (
    await createCustomer(owner, {
      kind: "company",
      name: "Acarreos Ñandú S.A.",
      phone: mobile(),
      idType: "cedula_juridica",
      idNumber: `3101${String(randomInt(1_000_000)).padStart(6, "0")}`,
      contactName: "Íñigo Muñoz",
    })
  ).id;
  for (let n = 1; n <= 4; n++)
    await createVehicle(owner, {
      customerId: acme,
      plate: plate(n),
      type: "automobile",
      makeId: "toyota",
    });
  const gone = await createCustomer(owner, {
    kind: "person",
    name: "Borrado Ñ",
    phone: mobile(),
  });
  await eraseCustomer(owner, gone.id);
  for (let n = 0; n < 21; n++)
    await createCustomer(owner, {
      kind: "person",
      name: `Mañana ${String(n).padStart(2, "0")}`,
      phone: mobile(),
    });
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
});

describe("Clientes, the list", () => {
  it("is for owners, admins and reception; a mechanic is refused", async () => {
    for (const role of ["owner", "admin", "reception"] as const)
      await expect(customerList(shop.ctx[role], {})).resolves.toBeTruthy();
    await expect(customerList(shop.ctx.mechanic, {})).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("pages live customers by name, 20 to a page, never an erased one", async () => {
    const first = await customerList(shop.ctx.reception, {});
    expect(first).toMatchObject({ total: 23, page: 1, pages: 2 });
    expect(first.rows).toHaveLength(20);
    expect(first.rows[0].name).toBe("Acarreos Ñandú S.A.");
    const second = await customerList(shop.ctx.reception, { page: 2 });
    expect(second.rows.map((r) => r.name)).toEqual([
      "Mañana 19",
      "Mañana 20",
      "Zúñiga Mora",
    ]);
    expect((await customerList(shop.ctx.owner, { page: 99 })).page).toBe(2);
  });

  it("gives each row its phone, a company's contact and up to 3 plates", async () => {
    const { rows } = await customerList(shop.ctx.reception, {});
    const row = rows.find((r) => r.id === acme)!;
    expect(row).toMatchObject({
      kind: "company",
      hasWhatsapp: true,
      phone: expect.stringMatching(/^\+5068/),
      contactName: "Íñigo Muñoz",
      vehicleCount: 4,
      matched: null,
    });
    expect(row.vehicles).toEqual([
      { plate: plate(1), noPlate: false },
      { plate: plate(2), noPlate: false },
      { plate: plate(3), noPlate: false },
    ]);
  });

  it("searches through R11's order, rows as the list's", async () => {
    const found = await customerList(shop.ctx.reception, {
      query: plate(4).toLowerCase(),
    });
    expect(found).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect(found.rows[0]).toMatchObject({
      id: acme,
      matched: "plate",
      matchedPlate: plate(4),
      vehicleCount: 4,
    });
    // The plate it was found by leads, even past the first 3.
    expect(found.rows[0].vehicles.map((v) => v.plate)).toEqual([
      plate(4),
      plate(1),
      plate(2),
    ]);
    const byName = await customerList(shop.ctx.owner, { query: "zuniga" });
    expect(byName.rows.map((r) => r.id)).toEqual([zuniga]);
  });

  it("shows another shop none of these", async () => {
    expect(await customerList(other.ctx.owner, {})).toMatchObject({
      total: 0,
      rows: [],
    });
    expect(
      (await customerList(other.ctx.owner, { query: "zuniga" })).rows,
    ).toEqual([]);
  });
});

describe("a customer's vehicles", () => {
  it("are read by every role, oldest first, with the catalog's names", async () => {
    for (const role of ["owner", "reception", "mechanic"] as const) {
      const list = await vehiclesOf(shop.ctx[role], acme);
      expect(list.map((v) => v.plate)).toEqual([1, 2, 3, 4].map(plate));
      expect(list[0]).toMatchObject({
        noPlate: false,
        type: "automobile",
        make: "Toyota",
        model: null,
      });
    }
  });

  it("are none for another shop, or a malformed id", async () => {
    expect(await vehiclesOf(other.ctx.owner, acme)).toEqual([]);
    expect(await vehiclesOf(shop.ctx.owner, "no-es-un-id")).toEqual([]);
  });
});

describe("a customer's trail, in pages", () => {
  it("pages the newest first, 10 to a page, each vehicle by its plate", async () => {
    for (let n = 0; n < 7; n++)
      await updateCustomer(shop.ctx.owner, acme, {
        kind: "company",
        name: `Acarreos Ñandú ${n}`,
        phone: (await customerList(shop.ctx.owner, { query: "acarreos" }))
          .rows[0].phone!,
        contactName: "Íñigo Muñoz",
      });
    const first = await customerTrail(shop.ctx.owner, acme);
    expect(first).toMatchObject({ page: 1, pages: 2 });
    expect(first.events).toHaveLength(10);
    expect(first.events[0]).toMatchObject({
      action: "customer.updated",
      detail: "name",
    });
    const last = await customerTrail(shop.ctx.admin, acme, 2);
    expect(last.events.map((e) => e.action)).toEqual([
      "vehicle.created",
      "customer.created",
    ]);
    expect(last.events[0].vehicle).toEqual({ plate: plate(1), noPlate: false });
    expect(last.events[1].vehicle).toBeNull();
  });
});
