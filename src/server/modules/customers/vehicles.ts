import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { VehicleType } from "@/lib/customers";
import { plateKey } from "@/lib/normalize";
import { vehicleLine } from "@/lib/customer-display";
import {
  DuplicatePlateError,
  StaleSaveError,
  withShop,
  type ShopContext,
} from "@/server/db";
import { assertCan } from "@/shared/permissions";
import { openDraft } from "../receptions/receptions";
import { liveCustomer, namesOf, savedBy } from "./customers";
import { fieldError, NotFoundError, SameOwnerError } from "./errors";
import { vehicleSchema, type VehicleInput } from "./schemas";

// A shop's vehicles (docs/f2.md); the database keeps the owners' history and the trail.

const uuid = z.uuid();

type CatalogPick = {
  type: VehicleType;
  makeId: string | null;
  modelId: string | null;
};

// A catalog make with a model of the type, and its model of the type (F2-G3); as vehicles_guard (MB032), only what changes is checked.
async function checkCatalog(
  db: Prisma.TransactionClient,
  v: CatalogPick,
  was: CatalogPick | null = null,
) {
  const retyped = !was || was.type !== v.type;
  if (v.makeId && (retyped || was.makeId !== v.makeId)) {
    const fits = await db.vehicleModel.findFirst({
      where: { makeId: v.makeId, types: { some: { type: v.type } } },
      select: { id: true },
    });
    if (!fits) throw fieldError("makeId");
  }
  if (
    v.modelId &&
    (retyped || was.modelId !== v.modelId || was.makeId !== v.makeId)
  ) {
    const fits = await db.vehicleModel.findFirst({
      where: {
        id: v.modelId,
        makeId: v.makeId ?? "",
        types: { some: { type: v.type } },
      },
      select: { id: true },
    });
    if (!fits) throw fieldError("modelId");
  }
}

// The vehicle that already has this plate, so the form can offer it.
async function refuseRepeat(
  db: Prisma.TransactionClient,
  v: { plate: string; noPlate: boolean },
  except: string | null,
) {
  const hit = await db.vehicle.findFirst({
    where: {
      plate: v.plate,
      noPlate: v.noPlate,
      ...(except ? { NOT: { id: except } } : {}),
    },
    select: { id: true },
  });
  if (hit) throw new DuplicatePlateError(hit.id);
}

/** `receive`: its reception's draft starts in the same transaction (F2-F), so neither is left without the other. */
export async function createVehicle(
  ctx: ShopContext,
  input: VehicleInput & { customerId: string },
  { receive = false } = {},
) {
  const data = vehicleSchema.parse(input);
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    if (receive) assertCan(me.role, { action: "receiveVehicles" });
    await liveCustomer(db, input.customerId);
    await checkCatalog(db, data);
    await refuseRepeat(db, data, null);
    const { id } = await db.vehicle.create({
      data: { ...data, shopId: ctx.shopId, customerId: input.customerId },
      select: { id: true },
    });
    if (!receive) return { id };
    const draft = await openDraft(db, ctx.shopId, id);
    return { id, reception: { id: draft.id, step: draft.step } };
  });
}

const owner = { select: { id: true, name: true } } as const;
const TRAIL_PAGE = 10;

const catalogNames = {
  type: true,
  make: { select: { name: true } },
  makeOther: true,
  model: { select: { name: true } },
  modelOther: true,
  year: true,
  color: true,
} as const;
type Named = {
  type: string;
  make: { name: string } | null;
  makeOther: string | null;
  model: { name: string } | null;
  modelOther: string | null;
  year: number | null;
  color: string | null;
};
const named = <T extends Named>({
  make,
  makeOther,
  model,
  modelOther,
  ...v
}: T) => ({
  ...v,
  make: make?.name ?? makeOther,
  model: model?.name ?? modelOther,
});

/** «Toyota Rush 2020 · Rojo, de Ana Mora»: the vehicle a repeated plate belongs to, as the form names it. */
export async function plateHolder(db: Prisma.TransactionClient, id: string) {
  const v = await db.vehicle.findFirst({
    where: { id },
    select: { ...catalogNames, customer: { select: { name: true } } },
  });
  if (!v) return null;
  return `${vehicleLine(named(v))}, de ${v.customer.name ?? "un cliente borrado"}`;
}

/** The live check (docs/forms.md, "Live checks"): the vehicle of this shop that has the plate typed, but the one being edited. */
export async function plateRepeat(
  ctx: ShopContext,
  typed: { plate: string; noPlate: boolean; except?: string },
) {
  const plate = plateKey(typed.plate, typed.noPlate);
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    if (!plate) return null;
    const hit = await db.vehicle.findFirst({
      where: {
        plate,
        noPlate: typed.noPlate,
        ...(typed.except && uuid.safeParse(typed.except).success
          ? { NOT: { id: typed.except } }
          : {}),
      },
      select: { id: true },
    });
    if (!hit) return null;
    return {
      existing: {
        field: "plate",
        id: hit.id,
        name: await plateHolder(db, hit.id),
      },
    };
  });
}

/** The vehicle, its owner and its owners' history, newest first; null if not in this shop. */
export async function vehicleById(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(ctx, async (db) => {
    const v = await db.vehicle.findFirst({
      where: { id },
      select: {
        id: true,
        plate: true,
        noPlate: true,
        type: true,
        make: { select: { id: true, name: true } },
        makeOther: true,
        model: { select: { id: true, name: true } },
        modelOther: true,
        year: true,
        color: true,
        vin: true,
        fuel: true,
        engine: true,
        createdAt: true,
        updatedAt: true,
        revision: true,
        updatedBy: true,
        customer: { select: { id: true, name: true, kind: true } },
        owners: {
          select: { customer: owner, fromAt: true, toAt: true },
          orderBy: { fromAt: "desc" },
        },
      },
    });
    if (!v) return null;
    const { customer, ...rest } = v;
    const updatedBy = await savedBy(db, rest.updatedBy);
    return { ...rest, updatedBy, owner: customer };
  });
}

/** A customer's current vehicles, oldest first, with the catalog's names; none from another shop. */
export async function vehiclesOf(ctx: ShopContext, customerId: string) {
  if (!uuid.safeParse(customerId).success) return [];
  return withShop(ctx, async (db) => {
    const rows = await db.vehicle.findMany({
      where: { customerId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, plate: true, noPlate: true, ...catalogNames },
    });
    return rows.map(named);
  });
}

/** The whole form as its page showed it (`seen`, its revision): a field left out is cleared. The owner changes only through changeVehicleOwner. */
export async function updateVehicle(
  ctx: ShopContext,
  id: string,
  input: VehicleInput,
  seen: number,
) {
  const data = vehicleSchema.parse(input);
  if (!uuid.safeParse(id).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    // Gone first: a vehicle not in this shop says so, whatever its plate.
    const was = await db.vehicle.findFirst({
      where: { id },
      select: { type: true, makeId: true, modelId: true, revision: true },
    });
    if (!was) throw new NotFoundError("vehicle");
    // Saved by someone since: the database takes only what changes nothing (MB051), before any field is judged.
    if (was.revision === seen) {
      await checkCatalog(db, data, was);
      await refuseRepeat(db, data, id);
    }
    const { count } = await db.vehicle.updateMany({
      where: { id },
      data: { ...data, revision: seen },
    });
    if (!count) throw new NotFoundError("vehicle");
  });
}

/** Moves the vehicle from the owner its page showed (`seen`); the database closes the old owner's row, opens the new one and writes both owners' lines (vehicles_log). */
export async function changeVehicleOwner(
  ctx: ShopContext,
  id: string,
  customerId: string,
  seen: string,
) {
  if (!uuid.safeParse(id).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    const v = await db.vehicle.findFirst({
      where: { id },
      select: { customerId: true },
    });
    if (!v) throw new NotFoundError("vehicle");
    if (v.customerId === customerId) throw new SameOwnerError();
    if (v.customerId !== seen) throw new StaleSaveError("saved_elsewhere");
    await liveCustomer(db, customerId);
    const { count } = await db.vehicle.updateMany({
      where: { id, customerId: seen },
      data: { customerId },
    });
    // Changed or gone between the read above and this write.
    if (!count) throw new StaleSaveError("saved_elsewhere");
  });
}

// A vehicle's own lines (F2-H3): created or edited, taken to the catalog (F2-M), an owner change once (by its new owner's line), a reception received.
const VEHICLE_LINES = [
  "vehicle.created",
  "vehicle.updated",
  "vehicle.catalogued",
  "vehicle.owner_changed",
  "reception.received",
];

/** The vehicle's own trail, newest first, for owners and administrators; an owner change once, by its new owner's line. */
export async function vehicleTrail(
  ctx: ShopContext,
  vehicleId: string,
  page = 1,
) {
  if (!uuid.safeParse(vehicleId).success)
    return { events: [], page: 1, pages: 1 };
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "readCustomerTrail" });
    const where = { vehicleId, action: { in: VEHICLE_LINES } };
    const total = await db.customerEvent.count({ where });
    const pages = Math.max(1, Math.ceil(total / TRAIL_PAGE));
    const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
    const rows = await db.customerEvent.findMany({
      where,
      orderBy: { seq: "desc" },
      skip: (at - 1) * TRAIL_PAGE,
      take: TRAIL_PAGE,
      select: {
        id: true,
        action: true,
        detail: true,
        was: true,
        becomes: true,
        createdAt: true,
        actorId: true,
        customer: owner,
        otherCustomer: owner,
        // Each visit, and its work order (docs/f3.md).
        reception: {
          select: {
            id: true,
            number: true,
            status: true,
            order: { select: { id: true, state: true } },
          },
        },
      },
    });
    const people = await namesOf(
      db,
      rows.map((e) => e.actorId),
    );
    const events = rows.map(({ otherCustomer, reception, ...e }) => ({
      ...e,
      reception: reception && {
        id: reception.id,
        number: reception.number,
        status: reception.status,
      },
      order: reception?.order ?? null,
      other: otherCustomer,
      actorName: (e.actorId && people.get(e.actorId)) ?? null,
    }));
    return { events, page: at, pages };
  });
}
