import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { DuplicatePlateError, withShop, type ShopContext } from "@/server/db";
import { assertCan } from "@/shared/permissions";
import { NotFoundError } from "./errors";
import { vehicleSchema, type VehicleInput } from "./schemas";

// A shop's vehicles (docs/f2.md); the database keeps the owners' history and the trail.

const uuid = z.uuid();

async function assertCustomer(db: Prisma.TransactionClient, id: string) {
  if (!uuid.safeParse(id).success) throw new NotFoundError("customer");
  const c = await db.customer.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!c) throw new NotFoundError("customer");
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

export async function createVehicle(
  ctx: ShopContext,
  input: VehicleInput & { customerId: string },
) {
  const data = vehicleSchema.parse(input);
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    await assertCustomer(db, input.customerId);
    await refuseRepeat(db, data, null);
    return db.vehicle.create({
      data: { ...data, shopId: ctx.shopId, customerId: input.customerId },
      select: { id: true },
    });
  });
}

const owner = { select: { id: true, name: true } } as const;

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
        kind: true,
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
        customer: owner,
        owners: {
          select: { customer: owner, fromAt: true, toAt: true },
          orderBy: { fromAt: "desc" },
        },
      },
    });
    if (!v) return null;
    const { customer, ...rest } = v;
    return { ...rest, owner: customer };
  });
}

// The whole form: a field left out is cleared. The owner changes only through changeVehicleOwner.
export async function updateVehicle(
  ctx: ShopContext,
  id: string,
  input: VehicleInput,
) {
  const data = vehicleSchema.parse(input);
  if (!uuid.safeParse(id).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    await refuseRepeat(db, data, id);
    const { count } = await db.vehicle.updateMany({ where: { id }, data });
    if (!count) throw new NotFoundError("vehicle");
  });
}

// The database closes the old owner's row and opens the new one (vehicles_log).
export async function changeVehicleOwner(
  ctx: ShopContext,
  id: string,
  customerId: string,
) {
  if (!uuid.safeParse(id).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    await assertCustomer(db, customerId);
    const { count } = await db.vehicle.updateMany({
      where: { id },
      data: { customerId },
    });
    if (!count) throw new NotFoundError("vehicle");
  });
}
