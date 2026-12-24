import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StaleSaveError } from "@/server/db";
import {
  createCustomer,
  customerById,
  updateCustomer,
} from "@/server/modules/customers/customers";
import {
  changeVehicleOwner,
  createVehicle,
  updateVehicle,
  vehicleById,
} from "@/server/modules/customers/vehicles";
import { profileOf, updateProfile } from "@/server/modules/people/profile";
import { shopDetails, updateShop } from "@/server/modules/shops/admin";
import { setEstimate } from "@/server/modules/receptions/receptions";
import { crDay } from "@/lib/acceptance";
import { receiveAsOwner } from "../support/received";
import { mobile, plateOf } from "../support/unique";
import { as, owner } from "./support/contexts";
import { teamShop } from "./support/team";

// A save from a form opened before someone else's save is refused, by the server and by the database (docs/forms.md, "Someone else's save"; MB051).

let shop: Awaited<ReturnType<typeof teamShop>>;
let customer: string;
let vehicle: string;
beforeAll(async () => {
  shop = await teamShop("Guardados");
  customer = (
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Begoña Núñez",
      phone: mobile(),
    })
  ).id;
  vehicle = (
    await createVehicle(shop.ctx.owner, {
      customerId: customer,
      plate: plateOf("GU"),
      type: "automobile",
      color: "red",
    })
  ).id;
});
afterAll(() => shop.cleanUp());

type Table = "customers" | "vehicles" | "shops" | "profiles";
const idOf = (table: Table) =>
  ({
    customers: customer,
    vehicles: vehicle,
    shops: shop.shopId,
    profiles: shop.ctx.reception.profileId,
  })[table];
const now = async (table: Table) =>
  (
    await owner.query(
      `SELECT revision${table === "profiles" ? "" : ", updated_by"} FROM ${table} WHERE id = $1`,
      [idOf(table)],
    )
  ).rows[0] as { revision: number; updated_by?: string | null };
// One statement as the role that saves that form, as SQL: the rule holds without the server.
const write = (table: Table, set: string, params: unknown[] = []) =>
  as(
    table === "profiles" ? "app_self" : "app_user",
    table === "profiles"
      ? { person: idOf(table) }
      : { person: shop.ctx.admin.profileId, shop: shop.shopId },
    `UPDATE ${table} SET ${set} WHERE id = '${idOf(table)}' RETURNING revision`,
    params,
  );
const VALUE: Record<Table, string> = {
  customers: "notes",
  vehicles: "engine",
  shops: "name",
  profiles: "name",
};

describe.each<Table>(["customers", "vehicles", "shops", "profiles"])(
  "the database: %s",
  (table) => {
    it("refuses a change that names a revision someone's save left behind, and counts one that names the current", async () => {
      const seen = await now(table);
      expect(
        await write(table, `${VALUE[table]} = 'Uno Ñ', revision = $1`, [
          seen.revision,
        ]),
      ).toEqual([{ revision: seen.revision + 1 }]);
      const after = await now(table);
      if (table !== "profiles")
        expect(after.updated_by).toBe(shop.ctx.admin.profileId);
      expect(
        await write(table, `${VALUE[table]} = 'Dos Ñ', revision = $1`, [
          seen.revision,
        ]),
      ).toBe("MB051");
      expect(
        await write(table, `${VALUE[table]} = 'Dos Ñ', revision = $1`, [
          seen.revision + 7,
        ]),
      ).toBe("MB051");
      expect(await now(table)).toEqual(after);
    });

    it("takes a save that changes nothing, from any revision, and counts none", async () => {
      await write(table, `${VALUE[table]} = 'Igual Ñ'`);
      const before = await now(table);
      expect(
        await write(table, `${VALUE[table]} = 'Igual Ñ', revision = $1`, [
          before.revision - 1,
        ]),
      ).toEqual([{ revision: before.revision }]);
      expect(await now(table)).toEqual(before);
    });

    it("counts a change that names no revision (another writer's), so an open form hears it", async () => {
      const before = await now(table);
      expect(await write(table, `${VALUE[table]} = 'Otro escritor'`)).toEqual([
        { revision: before.revision + 1 },
      ]);
    });
  },
);

describe("what counts as a change of the form", () => {
  it("a vehicle's new owner is not one: its edit form never shows them", async () => {
    const other = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Íñigo Peña",
      phone: mobile(),
    });
    const before = await now("vehicles");
    await changeVehicleOwner(shop.ctx.owner, vehicle, other.id, customer);
    expect((await now("vehicles")).revision).toBe(before.revision);
    await changeVehicleOwner(shop.ctx.owner, vehicle, customer, other.id);
  });

  it("an address noted at a sign-in is not one", async () => {
    const before = await now("profiles");
    await write("profiles", "email = 'otra@example.com'");
    expect(await now("profiles")).toEqual(before);
  });

  it("nobody writes who saved: only the database", async () => {
    for (const table of ["customers", "vehicles", "shops"] as const)
      expect(await write(table, "updated_by = NULL")).toBe("42501");
  });
});

describe("the server", () => {
  const outcome = (p: Promise<unknown>) =>
    p.then(
      () => "saved",
      (e: unknown) => (e instanceof StaleSaveError ? "stale" : String(e)),
    );

  it("two saves over one revision at the same instant: one lands, the other is refused by the row's own count", async () => {
    for (let i = 0; i < 5; i++) {
      const c = (await customerById(shop.ctx.owner, customer))!;
      const base = { kind: "person" as const, phone: c.contacts!.phone! };
      const names = [`Inés Ñ ${i}`, `Olga Ñ ${i}`];
      const said = await Promise.all(
        [shop.ctx.admin, shop.ctx.reception].map((ctx, n) =>
          outcome(
            updateCustomer(
              ctx,
              customer,
              { ...base, name: names[n] },
              c.revision,
            ),
          ),
        ),
      );
      expect([...said].sort()).toEqual(["saved", "stale"]);
      const now = (await customerById(shop.ctx.owner, customer))!;
      expect(now.name).toBe(names[said.indexOf("saved")]);
      expect(now.revision).toBe(c.revision + 1);
    }
  });

  it("a customer: two people save from the same page, and the second is refused with nothing lost", async () => {
    const c = (await customerById(shop.ctx.owner, customer))!;
    const phone = mobile();
    const input = { kind: "person" as const, name: "Begoña Núñez", phone };
    expect(
      await outcome(
        updateCustomer(shop.ctx.admin, customer, input, c.revision),
      ),
    ).toBe("saved");
    const mine = { ...input, phone: mobile(), notes: "Lo de recepción" };
    expect(
      await outcome(
        updateCustomer(shop.ctx.reception, customer, mine, c.revision),
      ),
    ).toBe("stale");
    const left = (await customerById(shop.ctx.owner, customer))!;
    expect(left.contacts?.phone).toBe(`+506${phone}`);
    expect(left.contacts?.notes).toBeNull();
    expect(left.updatedBy).toEqual({
      id: shop.ctx.admin.profileId,
      name: expect.any(String),
    });
    // The same values as saved are no conflict, whatever page they come from.
    expect(
      await outcome(
        updateCustomer(shop.ctx.reception, customer, input, c.revision),
      ),
    ).toBe("saved");
    expect(
      await outcome(
        updateCustomer(shop.ctx.reception, customer, mine, left.revision),
      ),
    ).toBe("saved");
  });

  it("a stale save says so before a repeated phone does", async () => {
    const taken = mobile();
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Otra Ñ",
      phone: taken,
    });
    const c = (await customerById(shop.ctx.owner, customer))!;
    expect(
      await outcome(
        updateCustomer(
          shop.ctx.owner,
          customer,
          { kind: "person", name: "Begoña Núñez", phone: taken },
          c.revision - 1,
        ),
      ),
    ).toBe("stale");
  });

  it("a vehicle", async () => {
    const v = (await vehicleById(shop.ctx.owner, vehicle))!;
    const input = { plate: v.plate, type: "automobile" as const };
    expect(
      await outcome(
        updateVehicle(
          shop.ctx.admin,
          vehicle,
          { ...input, color: "blue" },
          v.revision,
        ),
      ),
    ).toBe("saved");
    expect(
      await outcome(
        updateVehicle(
          shop.ctx.reception,
          vehicle,
          { ...input, color: "white" },
          v.revision,
        ),
      ),
    ).toBe("stale");
    const left = (await vehicleById(shop.ctx.owner, vehicle))!;
    expect(left.color).toBe("blue");
    expect(left.updatedBy?.id).toBe(shop.ctx.admin.profileId);
  });

  it("the shop's details", async () => {
    const s = await shopDetails(shop.ctx.owner);
    const input = { name: "Taller Ñ", canton: "103", phone: "2222-3333" };
    expect(await outcome(updateShop(shop.ctx.admin, input, s.revision))).toBe(
      "saved",
    );
    expect(
      await outcome(
        updateShop(shop.ctx.owner, { ...input, name: "Otro Ñ" }, s.revision),
      ),
    ).toBe("stale");
    const left = await shopDetails(shop.ctx.owner);
    expect(left).toMatchObject({
      name: "Taller Ñ",
      revision: s.revision + 1,
      updatedBy: { id: shop.ctx.admin.profileId },
    });
  });

  it("a profile, from two tabs of its person", async () => {
    const me = shop.ctx.reception.profileId;
    const p = (await profileOf(me))!;
    const input = { name: "Ñandú", phone: null, roleForm: null };
    expect(await outcome(updateProfile(me, input, p.revision))).toBe("saved");
    expect(
      await outcome(updateProfile(me, { ...input, name: "Zoé" }, p.revision)),
    ).toBe("stale");
    expect((await profileOf(me))?.name).toBe("Ñandú");
  });

  it("a vehicle's owner: another change meanwhile is refused, and says who has it now", async () => {
    const [b, c] = await Promise.all(
      ["Beatriz Ñ", "Carlos Ñ"].map((name) =>
        createCustomer(shop.ctx.owner, {
          kind: "person",
          name,
          phone: mobile(),
        }),
      ),
    );
    await changeVehicleOwner(shop.ctx.admin, vehicle, b.id, customer);
    expect(
      await outcome(
        changeVehicleOwner(shop.ctx.reception, vehicle, c.id, customer),
      ),
    ).toBe("stale");
    expect((await vehicleById(shop.ctx.owner, vehicle))?.owner.id).toBe(b.id);
    await changeVehicleOwner(shop.ctx.owner, vehicle, customer, b.id);
  });

  it("an estimated date: one set meanwhile is refused; a correction meanwhile is not its business", async () => {
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO receptions (shop_id, vehicle_id, damages) VALUES ($1, $2, '[]') RETURNING id",
      [shop.shopId, vehicle],
    );
    const id = rows[0].id;
    await receiveAsOwner(owner, "id = $1", [id]);
    const date = crDay(new Date(Date.now() + 5 * 86_400_000));
    const unset = { base_date: "", base_time: "" };
    expect(
      await setEstimate(shop.ctx.admin, id, { date, time: "10:00", ...unset }),
    ).toEqual({ ok: true });
    const mine = { date, time: "15:00" };
    expect(
      await setEstimate(shop.ctx.reception, id, { ...mine, ...unset }),
    ).toEqual({ ok: false, codes: ["recepcion.cambio"] });
    // A form that says nothing of what it showed saw no date.
    expect(await setEstimate(shop.ctx.reception, id, mine)).toEqual({
      ok: false,
      codes: ["recepcion.cambio"],
    });
    await owner.query(
      "UPDATE receptions SET reported = 'Otro ruido Ñ' WHERE id = $1",
      [id],
    );
    expect(
      await setEstimate(shop.ctx.reception, id, {
        ...mine,
        base_date: date,
        base_time: "10:00",
      }),
    ).toEqual({ ok: true });
  });
});
