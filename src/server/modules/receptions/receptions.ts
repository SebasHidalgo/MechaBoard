import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { vehicleLine } from "@/lib/customer-display";
import { phoneE164, plateKey } from "@/lib/normalize";
import {
  BROUGHT_BY_MAX,
  IN_PROGRESS_MAX,
  kmOf,
  ODOMETER_MAX,
  REPORTED_MAX,
} from "@/lib/reception";
import { withShop, type ShopContext } from "@/server/db";
import { assertCan, can } from "@/shared/permissions";
import { contactsOf, namesOf } from "../customers/customers";
import { NotFoundError } from "../customers/errors";

// Receiving a vehicle (docs/f2.md, R8; F2-F): drafts on the server, a step at a time; the database holds the owner, the number and the trail.

const uuid = z.uuid();
const PLATE_QUERY_MAX = 40;
// A search's answers: the exact plate and a few that start the same.
const NEAR = 5;

const vehicleSelect = {
  id: true,
  plate: true,
  noPlate: true,
  type: true,
  make: { select: { name: true } },
  makeOther: true,
  model: { select: { name: true } },
  modelOther: true,
  year: true,
  color: true,
  customer: { select: { id: true, name: true, kind: true, erasedAt: true } },
} as const;
type VehicleRow = Prisma.VehicleGetPayload<{ select: typeof vehicleSelect }>;

const lineOf = (v: VehicleRow) =>
  vehicleLine({
    make: v.make?.name ?? v.makeOther,
    model: v.model?.name ?? v.modelOther,
    year: v.year,
    color: v.color,
    type: v.type,
  });
const vehicleOf = (v: VehicleRow) => ({
  id: v.id,
  plate: v.plate,
  noPlate: v.noPlate,
  type: v.type,
  line: lineOf(v),
});
// An erased owner keeps the vehicle and loses the name (R16): «Cliente borrado».
const ownerOf = (v: VehicleRow) => ({
  id: v.customer.id,
  name: v.customer.name,
  kind: v.customer.kind,
  erased: v.customer.erasedAt !== null,
});

// Its last received visit, and its last reading (a visit may have had none).
async function historyOf(db: Prisma.TransactionClient, vehicleId: string) {
  const received = { vehicleId, status: "received" } as const;
  const [visit, reading] = await Promise.all([
    db.reception.findFirst({
      where: received,
      orderBy: { receivedAt: "desc" },
      select: { receivedAt: true, reported: true },
    }),
    db.reception.findFirst({
      where: { ...received, odometerKm: { not: null } },
      orderBy: { receivedAt: "desc" },
      select: { receivedAt: true, odometerKm: true },
    }),
  ]);
  return {
    lastVisit: visit?.receivedAt
      ? { at: visit.receivedAt, reported: visit.reported }
      : null,
    lastKm:
      reading?.receivedAt && reading.odometerKm !== null
        ? { at: reading.receivedAt, km: reading.odometerKm }
        : null,
  };
}

export type PlateFound = Awaited<ReturnType<typeof findPlate>>;

/** Step 1: the plate as typed finds its vehicle, an erased customer's too (docs/f2.md, F2-C), with its owner, history and open draft. */
export async function findPlate(ctx: ShopContext, typed: string) {
  const query = typed.trim().slice(0, PLATE_QUERY_MAX);
  const plate = plateKey(query);
  if (!query) return { plate, exact: null, near: [] };
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    // The search's own copy of the plate (R11): no hyphen, case or accent; its own query, so erased customers' vehicles stay.
    const ids = await db.$queryRaw<{ id: string }[]>`
      SELECT v.id FROM vehicles v
      WHERE v.shop_id = ${ctx.shopId}::uuid
        AND v.search_plate LIKE replace(app.search_key(${query}), ' ', '') || '%'
      ORDER BY v.search_plate = replace(app.search_key(${query}), ' ', '') DESC, v.plate
      LIMIT ${NEAR + 1}`;
    const rows = await db.vehicle.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      select: vehicleSelect,
    });
    const free = plateKey(query, true);
    const hit =
      rows.find((v) => !v.noPlate && v.plate === plate) ??
      rows.find((v) => v.noPlate && v.plate === free);
    const exact = hit
      ? {
          vehicle: vehicleOf(hit),
          owner: ownerOf(hit),
          ...(await historyOf(db, hit.id)),
          draft: await openDraftOf(db, hit.id),
        }
      : null;
    const near = ids
      .map((r) => rows.find((v) => v.id === r.id))
      .filter((v): v is VehicleRow => !!v && v !== hit)
      .slice(0, NEAR)
      .map((v) => ({ vehicle: vehicleOf(v), owner: ownerOf(v) }));
    return { plate, exact, near };
  });
}

// A vehicle's draft, who started it and when it last changed (amendment 6).
async function openDraftOf(db: Prisma.TransactionClient, vehicleId: string) {
  const d = await db.reception.findFirst({
    where: { vehicleId, status: "draft" },
    select: { id: true, step: true, updatedAt: true, createdBy: true },
  });
  if (!d) return null;
  const names = await namesOf(db, [d.createdBy]);
  return {
    id: d.id,
    step: d.step,
    updatedAt: d.updatedAt,
    by: (d.createdBy && names.get(d.createdBy)) ?? null,
  };
}

/** Starts a vehicle's reception, or answers with the one already open: one per vehicle, whoever started it. */
export async function openDraft(
  db: Prisma.TransactionClient,
  shopId: string,
  vehicleId: string,
) {
  const car = await db.vehicle.findFirst({
    where: { id: vehicleId },
    select: { id: true },
  });
  if (!car) throw new NotFoundError("vehicle");
  // The customer is the guard's to set; two people at once: the database keeps one draft, and both land on it.
  const insert = () => db.$queryRaw<{ id: string; step: number }[]>`
    INSERT INTO receptions (shop_id, vehicle_id) VALUES (${shopId}::uuid, ${vehicleId}::uuid)
    ON CONFLICT (shop_id, vehicle_id) WHERE status = 'draft' DO NOTHING
    RETURNING id, step`;
  const [made] = await insert();
  if (made) return made;
  // The open one gone since (discarded, expired, received): started again, once.
  const open =
    (await db.reception.findFirst({
      where: { vehicleId, status: "draft" },
      select: { id: true, step: true },
    })) ?? (await insert())[0];
  if (!open) throw new Error("reception: no draft to open");
  return open;
}

export async function startReception(ctx: ShopContext, vehicleId: string) {
  if (!uuid.safeParse(vehicleId).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    return openDraft(db, ctx.shopId, vehicleId);
  });
}

export type Draft = NonNullable<Awaited<ReturnType<typeof draftById>>>;

/** A draft as its steps show it, with the vehicle's last visit and reading; null once received, discarded or expired. */
export async function draftById(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(
    ctx,
    async (db, me) => {
      assertCan(me.role, { action: "receiveVehicles" });
      const d = await db.reception.findFirst({
        where: { id, status: "draft" },
        select: {
          id: true,
          step: true,
          revision: true,
          createdBy: true,
          createdAt: true,
          updatedAt: true,
          broughtByName: true,
          reported: true,
          odometerKm: true,
          fuel: true,
          vehicle: { select: vehicleSelect },
        },
      });
      if (!d) return null;
      const owner = ownerOf(d.vehicle);
      const seesContacts = can(me.role, { action: "viewCustomerContacts" });
      const [names, contacts, brought, history] = await Promise.all([
        namesOf(db, [d.createdBy]),
        owner.erased || !seesContacts
          ? null
          : contactsOf(db, [owner.id], false),
        // Who brought it's phone is a contact too (R12): its own function.
        seesContacts
          ? db.$queryRaw<{ brought_by_phone: string | null }[]>`
              SELECT brought_by_phone FROM app.reception_contacts(ARRAY[${id}]::uuid[])`
          : [],
        historyOf(db, d.vehicle.id),
      ]);
      return {
        id: d.id,
        step: d.step,
        revision: d.revision,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        by: (d.createdBy && names.get(d.createdBy)) ?? null,
        vehicle: vehicleOf(d.vehicle),
        owner: { ...owner, phone: contacts?.get(owner.id)?.phone ?? null },
        broughtByName: d.broughtByName,
        broughtByPhone: brought[0]?.brought_by_phone ?? null,
        reported: d.reported,
        odometerKm: d.odometerKm,
        fuel: d.fuel,
        ...history,
      };
    },
    { snapshot: true },
  );
}

/** The shop's drafts, the latest change first, for «En curso». */
export async function draftsInProgress(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const rows = await db.reception.findMany({
      where: { status: "draft" },
      orderBy: { updatedAt: "desc" },
      take: IN_PROGRESS_MAX,
      select: {
        id: true,
        step: true,
        updatedAt: true,
        createdBy: true,
        vehicle: { select: vehicleSelect },
      },
    });
    const names = await namesOf(
      db,
      rows.map((r) => r.createdBy),
    );
    return rows.map((r) => ({
      id: r.id,
      step: r.step,
      updatedAt: r.updatedAt,
      by: (r.createdBy && names.get(r.createdBy)) ?? null,
      vehicle: vehicleOf(r.vehicle),
      owner: ownerOf(r.vehicle),
    }));
  });
}

type Form = Record<string, string | undefined>;
type StepAnswer = { ok: true; step: number } | { ok: false; codes: string[] };
type Fields = Pick<
  Prisma.ReceptionUpdateManyMutationInput,
  "broughtByName" | "broughtByPhone" | "reported" | "odometerKm" | "fuel"
>;

const trimmed = (v: string | undefined) => (v ?? "").trim();
const length = (v: string) => [...v].length;

// Each step's fields as the database stores them, or the codes of what does not pass.
function fieldsOf(step: number, form: Form): Fields | string[] {
  if (step === 2) {
    const name = trimmed(form.broughtByName);
    const phone = trimmed(form.broughtByPhone);
    const codes: string[] = [];
    if (length(name) > BROUGHT_BY_MAX) codes.push("broughtByName");
    if (phone && !name) codes.push("broughtByName.falta");
    if (phone && !phoneE164(phone)) codes.push("broughtByPhone");
    return codes.length
      ? codes
      : {
          broughtByName: name || null,
          broughtByPhone: phone ? phoneE164(phone) : null,
        };
  }
  if (step === 3) {
    const reported = trimmed(form.reported).replace(/\r\n/g, "\n");
    return length(reported) > REPORTED_MAX
      ? ["reported"]
      : { reported: reported || null };
  }
  const km = kmOf(form.odometer ?? "");
  const fuel = trimmed(form.fuel);
  const codes: string[] = [];
  if (km !== null && !(Number.isSafeInteger(km) && km <= ODOMETER_MAX))
    codes.push("odometer");
  if (fuel && !/^[0-4]$/.test(fuel)) codes.push("fuel");
  return codes.length
    ? codes
    : { odometerKm: km, fuel: fuel ? Number(fuel) : null };
}

/** Saves a step of a draft as the page showed it (`revision`); another save meanwhile is refused, never overwritten. */
export async function saveStep(
  ctx: ShopContext,
  id: string,
  step: number,
  form: Form,
): Promise<StepAnswer> {
  // A revision that is none matches no row: the draft is either gone or changed.
  const revision = Number.isSafeInteger(Number(form.revision))
    ? Number(form.revision)
    : -1;
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  if (![2, 3, 4].includes(step))
    return { ok: false, codes: ["recepcion.cambio"] };
  const fields = fieldsOf(step, form);
  if (Array.isArray(fields)) return { ok: false, codes: fields };
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const d = await db.reception.findFirst({
      where: { id, status: "draft" },
      select: {
        vehicle: { select: { customer: { select: { erasedAt: true } } } },
      },
    });
    if (!d) return { ok: false, codes: ["recepcion.no-esta"] };
    // Past the vehicle, an erased owner stops the reception until it is changed (the database's MB029, too).
    if (d.vehicle.customer.erasedAt)
      return { ok: false, codes: ["cliente.borrado"] };
    const { count } = await db.reception.updateMany({
      where: { id, revision, status: "draft" },
      data: { ...fields, step },
    });
    return count === 1
      ? { ok: true, step }
      : { ok: false, codes: ["recepcion.cambio"] };
  });
}

/** Discards a draft as the page showed it; the trail keeps who did. */
export async function discardDraft(
  ctx: ShopContext,
  id: string,
  revision: number,
): Promise<{ ok: true } | { ok: false; codes: string[] }> {
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const { count } = await db.reception.deleteMany({
      where: { id, revision, status: "draft" },
    });
    if (count === 1) return { ok: true };
    const still = await db.reception.count({ where: { id, status: "draft" } });
    return {
      ok: false,
      codes: [still ? "recepcion.cambio" : "recepcion.no-esta"],
    };
  });
}
