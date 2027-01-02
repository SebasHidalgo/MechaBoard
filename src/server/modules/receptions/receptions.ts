import "server-only";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import {
  ACCEPTED_BY_MAX,
  crDay,
  estimateFields,
  estimateOf,
  lastEstimateDay,
  reviewChange,
  TERMS_VERSION,
  termsText,
} from "@/lib/acceptance";
import { yearOn } from "@/lib/calendar";
import { NOTICE } from "@/lib/customer-notice";
import { phoneShown } from "@/lib/customer-display";
import { isCorrectable, type Part, VOID_REASON_MAX } from "@/lib/corrections";
import { BASE } from "@/lib/form-changes";
import { phoneE164, plateKey } from "@/lib/normalize";
import {
  BROUGHT_BY_MAX,
  EARLIER,
  FUEL_UNREADABLE,
  IN_PROGRESS_MAX,
  kmOf,
  LAST_STEP,
  missingOf,
  nextStep,
  ODOMETER_MAX,
  ODOMETER_UNREADABLE,
  PHOTOS_NONE,
  PHOTOS_REASON_MAX,
  REPORTED_MAX,
} from "@/lib/reception";
import { GUIDED_PHOTOS, isGuided, type PhotoSlot } from "@/lib/photos";
import {
  BELONGINGS_NOTE_MAX,
  belongingsOf,
  belongingsText,
  storedBelongings,
  typedBelongings,
} from "@/lib/belongings";
import {
  damagesFrom,
  damagesOf,
  damagesText,
  type Drawing,
  DRAWINGS,
  drawingOf,
  storedDamages,
  keptDamages,
  keptFrom,
  typedDamages,
} from "@/lib/damage";
import {
  type FormStep,
  isFormStep,
  sameStep,
  STEP_FIELDS,
  type StepField,
  type StepValues,
} from "@/lib/step-values";
import {
  CorrectionClosedError,
  CustomerErasedError,
  DamageDrawingError,
  PhotoError,
  EstimatePassedError,
  OrderDeliveredError,
  withShop,
  type ShopContext,
} from "@/server/db";
import { assertCan, can, type Role } from "@/shared/permissions";
import { contactsOf, namesOf } from "../customers/customers";
import { NotFoundError, VehicleInShopError } from "../customers/errors";
import { customerEmail } from "../customers/schemas";
import { type OpenOrder, openOrderOf } from "../orders/open";
import { revisionOf } from "../revision";
import {
  lineOf,
  ownerAsReceived,
  type VehicleRow,
  vehicleSelect,
} from "./shown";

// Receiving a vehicle (docs/f2.md, R8; F2-F): drafts on the server, a step at a time; the database holds the owner, the number and the trail.

const uuid = z.uuid();
const PLATE_QUERY_MAX = 40;
// A search's answers: the exact plate and a few that start the same.
const NEAR = 5;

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

/** The text the customer accepts at the counter (R14), with the shop's name and phone now (R18). */
export const shopTerms = (shop: { name: string; phone: string }) => ({
  version: TERMS_VERSION,
  text: termsText(TERMS_VERSION, {
    name: shop.name,
    phone: phoneShown(shop.phone),
  }),
});

const part = (values: unknown[]) =>
  createHash("sha256")
    .update(JSON.stringify(values))
    .digest("base64url")
    .slice(0, 22);

/** Step 8's box, as what the customer reviewed (F2-H, F2-I): the draft's revision, its photos, the vehicle, its owner as shown, and the text, a part each (REVIEW_PARTS); a change to any unticks it, and says which. */
export function reviewedOf(
  d: {
    revision: number;
    photos: { id: string }[];
    vehicle: ReturnType<typeof vehicleOf>;
    owner: ReturnType<typeof ownerOf>;
  },
  terms: ReturnType<typeof shopTerms>,
) {
  const { vehicle: v, owner: o } = d;
  return [
    part([d.revision]),
    part(d.photos.map((p) => p.id).sort()),
    part([v.plate, v.noPlate, v.type, v.line]),
    part([o.id, o.name, o.kind, o.erased]),
    part([terms.version, terms.text]),
  ].join(".");
}

// Its last received visit, and its last reading (a visit may have had none).
async function historyOf(db: Prisma.TransactionClient, vehicleId: string) {
  const received = { vehicleId, status: "received" } as const;
  // One client per transaction: its queries go in turn (pg 9 refuses overlapping ones).
  const visit = await db.reception.findFirst({
    where: received,
    orderBy: { receivedAt: "desc" },
    select: { receivedAt: true, reported: true },
  });
  const reading = await db.reception.findFirst({
    where: { ...received, odometerKm: { not: null } },
    orderBy: { receivedAt: "desc" },
    select: { receivedAt: true, odometerKm: true },
  });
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
  // A NUL is no character of a plate, and the database's text takes none.
  const query = typed.replaceAll("\0", "").trim().slice(0, PLATE_QUERY_MAX);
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
    const owner = hit && ownerOf(hit);
    // «¿Es este?» says the owner's phone to the roles that see contacts (R12).
    const contacts =
      owner && !owner.erased && can(me.role, { action: "viewCustomerContacts" })
        ? await contactsOf(db, [owner.id], false)
        : null;
    const exact =
      hit && owner
        ? {
            vehicle: vehicleOf(hit),
            owner: { ...owner, phone: contacts?.get(owner.id)?.phone ?? null },
            ...(await historyOf(db, hit.id)),
            draft: await openDraftOf(db, hit.id),
            // In the shop now: not received again until that order is delivered (docs/f3.md, R7).
            order: await openOrderOf(db, hit.id),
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

/** Starts a vehicle's reception, or answers with the one already open: one per vehicle, whoever started it; none while the vehicle is in the shop (docs/f3.md, R7). */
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
  const order = await openOrderOf(db, vehicleId);
  if (order) throw new VehicleInShopError(order);
  // The customer is the guard's to set; two people at once: the database keeps one draft, and both land on it.
  const insert = () => db.$queryRaw<{ id: string; step: number }[]>`
    INSERT INTO receptions (shop_id, vehicle_id) VALUES (${shopId}::uuid, ${vehicleId}::uuid)
    ON CONFLICT (shop_id, vehicle_id) WHERE status = 'draft' DO NOTHING
    RETURNING id, step`;
  const [made] = await insert();
  if (made) return { ...made, made: true };
  const open = await db.reception.findFirst({
    where: { vehicleId, status: "draft" },
    select: { id: true, step: true },
  });
  if (open) return { ...open, made: false };
  // The open one gone since (discarded, expired, received): started again, once.
  const [again] = await insert();
  if (!again) throw new Error("reception: no draft to open");
  return { ...again, made: true };
}

export async function startReception(ctx: ShopContext, vehicleId: string) {
  if (!uuid.safeParse(vehicleId).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    return openDraft(db, ctx.shopId, vehicleId);
  });
}

// A restart reaches the customer's step at most: the report's is required, and what was typed is never carried (R8, F2-H3).
const RESTART_REACH = 2;

/** «Empezar otra con esto» (F2-F3): a new draft of the vehicle, reaching the step before the one typed; another open since is answered, never written over. */
export async function restartReception(
  ctx: ShopContext,
  vehicleId: string,
  step: FormStep,
) {
  if (!uuid.safeParse(vehicleId).success) throw new NotFoundError("vehicle");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const open = await openDraftOf(db, vehicleId);
    if (open) return { id: open.id, step: open.step, fresh: false };
    const d = await openDraft(db, ctx.shopId, vehicleId);
    // Another person's start, committed since the check above: theirs is answered, never pushed on.
    if (!d.made) return { id: d.id, step: d.step, fresh: false };
    // An erased owner stops it at step 2 (MB029): it is changed there first.
    const car = await db.vehicle.findFirst({
      where: { id: vehicleId },
      select: { customer: { select: { erasedAt: true } } },
    });
    const reach = car?.customer.erasedAt
      ? 1
      : Math.min(step - 1, RESTART_REACH);
    if (reach > d.step)
      await db.reception.updateMany({
        where: { id: d.id },
        data: { step: reach },
      });
    return { id: d.id, step: Math.max(reach, d.step), fresh: true };
  });
}

/** Why a reception is no longer a draft: received, or gone (discarded or expired). */
export async function goneAs(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return "discarded" as const;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const received = await db.reception.count({
      where: { id, status: { in: ["received", "voided"] } },
    });
    return received ? ("received" as const) : ("discarded" as const);
  });
}

const photoSelect = {
  id: true,
  slot: true,
  zone: true,
  caption: true,
  thumbPath: true,
  seen: true,
  createdAt: true,
} as const;
// Step 7's guided photos taken: one a slot at most (reception_photos_slot_key).
const guidedOf = (photos: { slot: PhotoSlot }[]) =>
  photos.filter((p) => isGuided(p.slot)).length;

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
          updatedBy: true,
          createdAt: true,
          updatedAt: true,
          broughtByName: true,
          reported: true,
          odometerKm: true,
          odometerUnreadable: true,
          fuel: true,
          fuelUnreadable: true,
          damages: true,
          belongings: true,
          belongingsNote: true,
          photosNoneReason: true,
          photos: {
            select: photoSelect,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          },
          vehicle: { select: vehicleSelect },
        },
      });
      if (!d) return null;
      const owner = ownerOf(d.vehicle);
      // The marks on the drawing of the vehicle's type as it is now; those of zones it lacks are left out, and counted.
      const drawing = drawingOf(d.vehicle.type);
      const damages = storedDamages(d.damages, drawing);
      const stored = Array.isArray(d.damages) ? d.damages.length : 0;
      const seesContacts = can(me.role, { action: "viewCustomerContacts" });
      const names = await namesOf(db, [d.createdBy, d.updatedBy]);
      const contacts =
        owner.erased || !seesContacts
          ? null
          : await contactsOf(db, [owner.id], false);
      // Who brought it's phone is a contact too (R12): its own function.
      const brought = seesContacts
        ? await db.$queryRaw<{ brought_by_phone: string | null }[]>`
            SELECT brought_by_phone FROM app.reception_contacts(ARRAY[${id}]::uuid[])`
        : [];
      const history = await historyOf(db, d.vehicle.id);
      return {
        id: d.id,
        step: d.step,
        revision: d.revision,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        by: (d.createdBy && names.get(d.createdBy)) ?? null,
        // Who saved it last (F2-F2): a step updated live names them.
        updatedBy: d.updatedBy
          ? { id: d.updatedBy, name: names.get(d.updatedBy) ?? null }
          : null,
        vehicle: vehicleOf(d.vehicle),
        // The email too: step 8's «por enlace» sends its code there, or asks for one (F2-J4).
        owner: {
          ...owner,
          phone: contacts?.get(owner.id)?.phone ?? null,
          email: contacts?.get(owner.id)?.email ?? null,
        },
        broughtByName: d.broughtByName,
        broughtByPhone: brought[0]?.brought_by_phone ?? null,
        reported: d.reported,
        odometerKm: d.odometerKm,
        odometerUnreadable: d.odometerUnreadable,
        fuel: d.fuel,
        fuelUnreadable: d.fuelUnreadable,
        drawing,
        damages,
        damagesLeft: stored - (damages?.length ?? 0),
        belongings: storedBelongings(d.belongings),
        belongingsNote: d.belongingsNote,
        photos: d.photos,
        guided: guidedOf(d.photos),
        photosNoneReason: d.photosNoneReason,
        ...history,
      };
    },
    { snapshot: true },
  );
}

/** How many drafts the shop has open: «En curso»'s count on «Recibir» (F2-F5); none for a role that does not receive. */
export async function draftCount(ctx: ShopContext) {
  return withShop(ctx, async (db, me) =>
    can(me.role, { action: "receiveVehicles" })
      ? db.reception.count({ where: { status: "draft" } })
      : 0,
  );
}

/** The shop's drafts, by when each started, for «En curso». */
export async function draftsInProgress(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const rows = await db.reception.findMany({
      where: { status: "draft" },
      // By when it started: a save never moves a row someone is reading (docs/realtime.md).
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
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

/** Received for the customer to accept through the link, not yet (F2-J3): the board page's «Esperan aceptación», the longest waiting first; an erased customer's link ended, so theirs is left out. */
export async function awaitingAcceptance(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const rows = await db.reception.findMany({
      where: {
        status: "received",
        acceptedVia: "link",
        acceptedAt: null,
        customerSnapshot: { not: Prisma.DbNull },
      },
      orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      take: IN_PROGRESS_MAX,
      select: {
        id: true,
        number: true,
        receivedAt: true,
        plateSnapshot: true,
        customerSnapshot: true,
        vehicle: { select: vehicleSelect },
      },
    });
    return rows.flatMap((r) => {
      if (r.number === null || !r.receivedAt) return [];
      const vehicle = vehicleOf(r.vehicle);
      return [
        {
          id: r.id,
          number: r.number,
          receivedAt: r.receivedAt,
          vehicle: { ...vehicle, plate: r.plateSnapshot ?? vehicle.plate },
          owner: ownerAsReceived(r.customerSnapshot),
        },
      ];
    });
  });
}

type Form = Record<string, string | undefined>;
type StepAnswer = { ok: true; step: number } | { ok: false; codes: string[] };
type Fields = Pick<
  Prisma.ReceptionUpdateManyMutationInput,
  | "broughtByName"
  | "broughtByPhone"
  | "reported"
  | "odometerKm"
  | "odometerUnreadable"
  | "fuel"
  | "fuelUnreadable"
  | "damages"
  | "belongings"
  | "belongingsNote"
  | "photosNoneReason"
>;

const trimmed = (v: string | undefined) => (v ?? "").trim();
const length = (v: string) => [...v].length;

// Each step's fields as the database stores them, or the codes of what does not pass; the marks' step needs the drawing and the marks saved. A move keeps a step's missing answer as none (F2-I3).
function fieldsOf(
  step: number,
  form: Form,
  marks?: { drawing: Drawing; was: unknown },
  moving = false,
): Fields | string[] | null {
  if (step === 5) {
    if (!marks) return null;
    const { drawing, was } = marks;
    const read = damagesOf(form, drawing, storedDamages(was, drawing), moving);
    return "codes" in read
      ? read.codes
      : { damages: read.damages ?? Prisma.DbNull };
  }
  if (step === 6) {
    const read = belongingsOf(form, moving);
    return "codes" in read
      ? read.codes
      : {
          belongings: read.belongings ?? Prisma.DbNull,
          belongingsNote: read.note,
        };
  }
  // The photos travel on their own (the photo's route); the step saves only «none» and why (R9, F2-I).
  if (step === 7) {
    if (form[PHOTOS_NONE] !== "1") return { photosNoneReason: null };
    const reason = trimmed(form.photosNoneReason).replace(/\r\n/g, "\n");
    if (!reason) return ["photosNoneReason.falta"];
    return length(reason) > PHOTOS_REASON_MAX
      ? ["photosNoneReason"]
      : { photosNoneReason: reason };
  }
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
  // Required (R8, F2-H3): the customer's words, a shortcut's sentence among them.
  if (step === 3) {
    const reported = trimmed(form.reported).replace(/\r\n/g, "\n");
    if (!reported) return moving ? { reported: null } : ["reported.falta"];
    return length(reported) > REPORTED_MAX ? ["reported"] : { reported };
  }
  // Each reading, or its «none» checkbox; never both (R8, F2-H3).
  const km = kmOf(form.odometer ?? "");
  const fuel = trimmed(form.fuel);
  const noKm = form[ODOMETER_UNREADABLE] === "1";
  const noFuel = form[FUEL_UNREADABLE] === "1";
  const codes: string[] = [];
  if (km !== null && !(Number.isSafeInteger(km) && km <= ODOMETER_MAX))
    codes.push("odometer");
  else if (km !== null && noKm) codes.push(`${ODOMETER_UNREADABLE}.ambos`);
  else if (km === null && !noKm && !moving) codes.push("odometer.falta");
  if (fuel && !/^[0-4]$/.test(fuel)) codes.push("fuel");
  else if (fuel && noFuel) codes.push(`${FUEL_UNREADABLE}.ambos`);
  else if (!fuel && !noFuel && !moving) codes.push("fuel.falta");
  return codes.length
    ? codes
    : {
        odometerKm: km,
        odometerUnreadable: noKm,
        fuel: fuel ? Number(fuel) : null,
        fuelUnreadable: noFuel,
      };
}

// A required step before `before` saved without its answer, on the drawing the vehicle has now (R8; F2-G2, F2-H3): its refusal's code.
function earlierMissing(
  d: {
    photos: { slot: PhotoSlot }[];
    photosNoneReason: string | null;
    reported: string | null;
    odometerKm: number | null;
    odometerUnreadable: boolean;
    fuel: number | null;
    fuelUnreadable: boolean;
    damages: Prisma.JsonValue;
    belongings: Prisma.JsonValue;
  },
  drawing: Drawing,
  before: number,
) {
  const [first] = missingOf({
    ...d,
    step: before - 1,
    damages: storedDamages(d.damages, drawing),
    belongings: storedBelongings(d.belongings),
    guided: guidedOf(d.photos),
  });
  return first && EARLIER[first.n].code;
}

/** One writer at a time per reception, before any row it reads or locks: a draft's saves, receiving, discarding and its photos (bootstrap.sql, app.hold_reception). */
export const holdReception = (db: Prisma.TransactionClient, id: string) =>
  db.$executeRaw`SELECT app.hold_reception(${id}::uuid)`;

// A write the page's revision missed: saved by someone since, received, or gone.
async function whyNot(db: Prisma.TransactionClient, id: string) {
  const r = await db.reception.findFirst({
    where: { id },
    select: { status: true },
  });
  if (!r) return "recepcion.no-esta";
  return r.status === "draft" ? "recepcion.cambio" : "recepcion.recibida";
}

// The step as the page drew it (`base_<field>`) and as it is sent, the same once written as saved: a move with nothing to write.
function asDrawn(step: FormStep, form: Form) {
  const base: Partial<StepValues> = {};
  const typed: Partial<StepValues> = {};
  for (const f of STEP_FIELDS[step]) {
    const drawn = form[`${BASE}${f}`];
    if (drawn === undefined) return false;
    base[f] = drawn;
    typed[f] = LISTS[f]?.(form) ?? form[f] ?? "";
  }
  // Unticked, «No se pudieron tomar fotos» has no reason, whatever its field holds.
  if (step === 7 && form[PHOTOS_NONE] !== "1") typed.photosNoneReason = "";
  return sameStep(step, typed, base);
}

/** Saves a step of a draft as the page showed it (`revision`); another save meanwhile is refused, never overwritten unless `replacing` («Guardar lo mío»). `moving`: saved as typed, its answer missing too, the furthest step unchanged (F2-I3). */
export async function saveStep(
  ctx: ShopContext,
  id: string,
  step: number,
  form: Form,
  { replacing = false, moving = false } = {},
): Promise<StepAnswer> {
  const revision = revisionOf(form.revision);
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  if (!isFormStep(step)) return { ok: false, codes: ["recepcion.cambio"] };
  const typed = fieldsOf(step, form, undefined, moving);
  const save = withShop(ctx, async (db, me): Promise<StepAnswer> => {
    assertCan(me.role, { action: "receiveVehicles" });
    await holdReception(db, id);
    const d = await db.reception.findFirst({
      where: { id },
      select: {
        status: true,
        revision: true,
        step: true,
        reported: true,
        odometerKm: true,
        odometerUnreadable: true,
        fuel: true,
        fuelUnreadable: true,
        damages: true,
        belongings: true,
        photosNoneReason: true,
        photos: { select: { slot: true } },
        vehicle: {
          select: { type: true, customer: { select: { erasedAt: true } } },
        },
      },
    });
    if (!d) return { ok: false, codes: ["recepcion.no-esta"] };
    if (d.status !== "draft")
      return { ok: false, codes: ["recepcion.recibida"] };
    // The vehicle and the customer before any later step (R8, the database's MB033).
    if (step > 2 && d.step < 2)
      return { ok: false, codes: ["recepcion.orden"] };
    // A move writes a step the list offers: one seen, or the next (F2-I3; the database's MB033).
    if (moving && step > nextStep(d.step))
      return { ok: false, codes: ["recepcion.adelante"] };
    // Past the vehicle, an erased owner stops the reception until it is changed (the database's MB029, too).
    if (d.vehicle.customer.erasedAt)
      return { ok: false, codes: ["cliente.borrado"] };
    // The marks are read on the drawing of the vehicle's type, as the database holds them (app.damages_ok).
    const drawing = drawingOf(d.vehicle.type);
    // Each required step before this one, answered (R8, F2-H3; the database's MB038, MB039, MB034, MB040); a move leaves them to «Seguir» and «Recibir».
    const earlier = !moving && earlierMissing(d, drawing, step);
    if (earlier) return { ok: false, codes: [earlier] };
    // Gone, received or a step before it to answer first: then the fields have nothing to say (F2-H2, F2-H3).
    if (Array.isArray(typed)) return { ok: false, codes: typed };
    // A page that showed another type's drawing names zones this one lacks: refused, never left out in silence.
    if (step === 5 && form.drawing !== drawing)
      return { ok: false, codes: ["recepcion.dibujo"] };
    // What each part offers follows the marks saved: a page left behind hears of the other save, not of its damages; a move with nothing typed, of neither.
    if (step === 5 && d.revision !== revision) {
      if (!moving || !asDrawn(step, form))
        return { ok: false, codes: ["recepcion.cambio"] };
      // Its marks are the page's own; a note without its damage is typed, and said: never dropped in silence.
      const was = damagesFrom(form.base_damages ?? "");
      const kept = damagesOf(form, drawing, was, true);
      return "codes" in kept
        ? { ok: false, codes: kept.codes }
        : { ok: true, step };
    }
    const fields =
      typed ?? fieldsOf(step, form, { drawing, was: d.damages }, moving);
    if (!fields || Array.isArray(fields))
      return { ok: false, codes: fields ?? [] };
    // The five photos or «none» with its reason, never both (R9; the database's MB041, MB042).
    if (step === 7 && fields.photosNoneReason && d.photos.length)
      return { ok: false, codes: [`${PHOTOS_NONE}.ambos`] };
    if (
      step === 7 &&
      !moving &&
      !fields.photosNoneReason &&
      guidedOf(d.photos) < GUIDED_PHOTOS
    )
      return { ok: false, codes: ["photos"] };
    if (moving && asDrawn(step, form)) return { ok: true, step };
    // The trail's «guardó lo suyo sobre lo de otra persona» (bootstrap.sql, receptions_log).
    if (replacing)
      await db.$executeRaw`SELECT set_config('app.replacing', 'on', true)`;
    // The database's own rule for a move (bootstrap.sql, receptions_guard).
    if (moving)
      await db.$executeRaw`SELECT set_config('app.moving', 'on', true)`;
    const { count } = await db.reception.updateMany({
      where: { id, revision, status: "draft" },
      data: { ...fields, step },
    });
    if (count !== 1) return { ok: false, codes: [await whyNot(db, id)] };
    // A conflict's copy of what was typed (no scripts) is done with once saved.
    await db.receptionConflict.deleteMany({ where: { receptionId: id } });
    return { ok: true, step };
  });
  // The type changed between the read above and the write: the guard refused the marks, and the page draws the new drawing.
  return save.catch((e: unknown) => {
    if (e instanceof DamageDrawingError)
      return { ok: false, codes: ["recepcion.dibujo"] };
    // A photo sent meanwhile, on another device.
    if (e instanceof PhotoError)
      return { ok: false, codes: [`${PHOTOS_NONE}.ambos`] };
    throw e;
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
    await holdReception(db, id);
    const { count } = await db.reception.deleteMany({
      where: { id, revision, status: "draft" },
    });
    if (count === 1) return { ok: true };
    return { ok: false, codes: [await whyNot(db, id)] };
  });
}

type ReceiveAnswer =
  | { ok: true; number: number; pending: boolean }
  // `order`: the one its vehicle is in the shop with.
  | { ok: false; codes: string[]; order?: OpenOrder };

/** Receives a draft from step 8 (docs/f2.md, R8, F2-H, F2-J3): accepted at the counter as the customer reviewed it (`agreed`), or pending their acceptance through the link, whose code needs the customer's email: typed here when they have none, it is saved to them as an edit (F2-J4); the number; no date, set after the diagnosis. */
export async function receiveReception(
  ctx: ShopContext,
  id: string,
  form: Form,
): Promise<ReceiveAnswer> {
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  const link = form.via === "link";
  if (!link && form.via !== "counter") return { ok: false, codes: ["via"] };
  const name = trimmed(form.acceptedBy);
  const codes: string[] = [];
  if (!link && !form.agreed) codes.push("agreed");
  if (!link && !name) codes.push("acceptedBy");
  else if (!link && length(name) > ACCEPTED_BY_MAX)
    codes.push("acceptedBy.largo");
  const typed = customerEmail.safeParse(form.email);
  if (link && !typed.success) codes.push("email.formato");
  if (codes.length) return { ok: false, codes };
  return withShop(ctx, async (db, me): Promise<ReceiveAnswer> => {
    assertCan(me.role, { action: "receiveVehicles" });
    // A photo sent or taken out meanwhile waits for this, or is read below: the customer accepts what was there.
    await holdReception(db, id);
    // The vehicle and its owner held as read until this records: the box's check and the guard's copies see the same.
    await db.$queryRaw`
      SELECT 1 FROM receptions r
      JOIN vehicles v ON v.id = r.vehicle_id
      JOIN customers c ON c.id = v.customer_id
      WHERE r.id = ${id}::uuid
      FOR SHARE OF v, c`;
    const d = await db.reception.findFirst({
      where: { id },
      select: {
        status: true,
        step: true,
        revision: true,
        reported: true,
        odometerKm: true,
        odometerUnreadable: true,
        fuel: true,
        fuelUnreadable: true,
        damages: true,
        belongings: true,
        photosNoneReason: true,
        photos: { select: { id: true, slot: true } },
        vehicle: { select: vehicleSelect },
      },
    });
    if (!d) return { ok: false, codes: ["recepcion.no-esta"] };
    if (d.status !== "draft")
      return { ok: false, codes: ["recepcion.recibida"] };
    // Every step before receiving is required (R8, F2-H3, F2-I; the database's MB033, MB029, MB038, MB039, MB034, MB040, MB041).
    if (d.step < 2) return { ok: false, codes: ["recepcion.orden"] };
    if (d.vehicle.customer.erasedAt)
      return { ok: false, codes: ["cliente.borrado"] };
    const earlier = earlierMissing(d, drawingOf(d.vehicle.type), LAST_STEP);
    if (earlier) return { ok: false, codes: [earlier] };
    // Under the vehicle's lock: a delivery reopened meanwhile waits for this, or is seen here (docs/f3.md, R7).
    const order = await openOrderOf(db, d.vehicle.id);
    if (order) return { ok: false, codes: ["vehiculo.en-taller"], order };
    const terms = shopTerms(
      await db.shop.findUniqueOrThrow({
        where: { id: ctx.shopId },
        select: { name: true, phone: true },
      }),
    );
    // Ticked for another page: something it showed changed since, so the customer has not reviewed this.
    const shown = { vehicle: vehicleOf(d.vehicle), owner: ownerOf(d.vehicle) };
    const cause = link
      ? null
      : reviewChange(
          form.agreed ?? "",
          reviewedOf(
            { revision: d.revision, photos: d.photos, ...shown },
            terms,
          ),
        );
    if (cause) return { ok: false, codes: [`agreed.${cause}`] };
    // Through the link, the code goes to the customer's email: theirs, or the one typed here, saved to them as an edit with its history line.
    if (link) {
      const owner = d.vehicle.customer.id;
      if (!(await contactsOf(db, [owner], false)).get(owner)?.email) {
        const email = typed.success ? typed.data : null;
        if (!email) return { ok: false, codes: ["email"] };
        await db.customer.updateMany({ where: { id: owner }, data: { email } });
      }
    }
    // The text kept is the one the customer read, or will read on their link's page.
    const { count } = await db.reception.updateMany({
      where: { id, revision: d.revision, status: "draft" },
      data: {
        status: "received",
        ...(link ? { acceptedVia: "link" as const } : { acceptedBy: name }),
        termsVersion: terms.version,
        termsText: terms.text,
        // Pending, the customer's own «Acepto» writes the notice's (app.reception_accept).
        ...(!link && { noticeVersion: NOTICE.version }),
      },
    });
    const after = await db.reception.findFirst({
      where: { id },
      select: { number: true },
    });
    if (count === 1 && after?.number)
      return { ok: true, number: after.number, pending: link };
    // Someone else received it first, or saved a step the customer has not reviewed.
    const why = await whyNot(db, id);
    return {
      ok: false,
      codes: [why === "recepcion.cambio" && !link ? "agreed.anotado" : why],
    };
  });
}

type Answer = { ok: true } | { ok: false; codes: string[]; last?: string };

// R12: the owner and the admin correct any day, reception on the day it was received, in Costa Rica.
export const mayCorrect = (role: Role, receivedAt: Date, now: Date) =>
  can(role, {
    action: "correctReception",
    sameDay: crDay(receivedAt) === crDay(now),
  });

// Why a correction or a voiding found no row as the page showed it: voided, changed since, or not a received one.
async function whyNotNow(db: Prisma.TransactionClient, id: string) {
  const r = await db.reception.findFirst({
    where: { id },
    select: { status: true },
  });
  if (!r || r.status === "draft") return "recepcion.no-esta";
  return r.status === "voided" ? "recepcion.anulada" : "recepcion.cambio";
}

// A refusal the database answered for a write the server checked first: the clock or another person, a moment later.
function laterRefusal(e: unknown): Answer {
  if (e instanceof EstimatePassedError)
    return { ok: false, codes: ["time.pasada"] };
  if (e instanceof CorrectionClosedError)
    return { ok: false, codes: ["correccion.plazo"] };
  if (e instanceof CustomerErasedError)
    return { ok: false, codes: ["cliente.borrado"] };
  if (e instanceof OrderDeliveredError)
    return { ok: false, codes: ["orden.entregada"] };
  throw e;
}

/** Corrects one part of a received reception as the page showed it (`revision`), R12 and F2-H2; the database records from what to what, and the trail's line. */
export async function correctReception(
  ctx: ShopContext,
  id: string,
  step: number,
  form: Form,
  now = new Date(),
): Promise<Answer> {
  const revision = revisionOf(form.revision);
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  if (!isCorrectable(step)) return { ok: false, codes: ["correccion.parte"] };
  const save = withShop(ctx, async (db, me): Promise<Answer> => {
    // A mechanic never corrects (R12): only a forged request gets here.
    if (me.role === "mechanic")
      assertCan(me.role, { action: "correctReception", sameDay: true });
    const r = await db.reception.findFirst({
      where: { id },
      select: {
        status: true,
        revision: true,
        receivedAt: true,
        damageDrawing: true,
        customer: { select: { erasedAt: true } },
        broughtByName: true,
        reported: true,
        odometerKm: true,
        odometerUnreadable: true,
        fuel: true,
        fuelUnreadable: true,
        damages: true,
        belongings: true,
        belongingsNote: true,
      },
    });
    if (!r || r.status === "draft" || !r.receivedAt)
      return { ok: false, codes: ["recepcion.no-esta"] };
    if (r.status === "voided")
      return { ok: false, codes: ["recepcion.anulada"] };
    if (!mayCorrect(me.role, r.receivedAt, now))
      return { ok: false, codes: ["correccion.plazo"] };
    // Nothing is written back about an erased customer (R16; the database's MB029).
    if (r.customer.erasedAt) return { ok: false, codes: ["cliente.borrado"] };
    // The marks on the drawing received.
    const drawing =
      r.damageDrawing && Object.hasOwn(DRAWINGS, r.damageDrawing)
        ? (r.damageDrawing as Drawing)
        : undefined;
    // As a draft's step 5: what a part offers follows the marks saved.
    if (step === 5 && r.revision !== revision)
      return { ok: false, codes: ["recepcion.cambio"] };
    const fields = fieldsOf(
      step,
      form,
      drawing && { drawing, was: r.damages },
    ) ?? ["damages"];
    if (Array.isArray(fields)) return { ok: false, codes: fields };
    // Who brought it's phone, read as the contacts are: a mechanic never gets here.
    const phone =
      "broughtByPhone" in fields
        ? ((
            await db.$queryRaw<{ brought_by_phone: string | null }[]>`
              SELECT brought_by_phone FROM app.reception_contacts(ARRAY[${id}]::uuid[])`
          )[0]?.brought_by_phone ?? null)
        : null;
    // The marks as read: one saved before DANOS3 is no change by its shape alone.
    const damages = drawing ? storedDamages(r.damages, drawing) : r.damages;
    if (unchanged(fields, { ...r, damages, broughtByPhone: phone }))
      return { ok: false, codes: ["correccion.igual"] };
    // The policy reaches a received reception only for a statement that says it corrects (bootstrap.sql, receptions_writers_change).
    await db.$executeRaw`SELECT set_config('app.correcting', 'on', true)`;
    const { count } = await db.reception.updateMany({
      where: { id, revision, status: "received" },
      data: fields,
    });
    if (count !== 1) return { ok: false, codes: [await whyNotNow(db, id)] };
    return { ok: true };
  });
  return save.catch(laterRefusal);
}

// The part saved as it already is: nothing to correct, so no line and no new revision for pages left open.
function unchanged(fields: object, now: object) {
  const was = now as Record<string, unknown>;
  return Object.entries(fields).every(
    ([k, v]) => v === undefined || isDeepStrictEqual(v, was[k] ?? null),
  );
}

/** Sets or changes a received reception's estimated date (docs/f2.md, R8, F2-J3): the roles that receive, any day, never once its customer is erased (F2-K2); never past, within the receipt's year; the database writes its history's line, who and when. */
export async function setEstimate(
  ctx: ShopContext,
  id: string,
  form: Form,
  now = new Date(),
): Promise<Answer> {
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  const save = withShop(ctx, async (db, me): Promise<Answer> => {
    assertCan(me.role, { action: "receiveVehicles" });
    const r = await db.reception.findFirst({
      where: { id },
      select: {
        status: true,
        receivedAt: true,
        promisedAt: true,
        customer: { select: { erasedAt: true } },
      },
    });
    if (!r || r.status === "draft" || !r.receivedAt)
      return { ok: false, codes: ["recepcion.no-esta"] };
    if (r.status === "voided")
      return { ok: false, codes: ["recepcion.anulada"] };
    if (r.customer.erasedAt) return { ok: false, codes: ["cliente.borrado"] };
    const estimate = estimateOf(form, now, r.receivedAt);
    if ("codes" in estimate)
      return {
        ok: false,
        codes: estimate.codes,
        last: lastEstimateDay(r.receivedAt),
      };
    if (r.promisedAt?.getTime() === estimate.at.getTime())
      return { ok: false, codes: ["fecha.igual"] };
    // Set by someone else since the page showed it (docs/forms.md, "Someone else's save"): only the date counts, not a correction.
    const { date, time } = estimateFields(r.promisedAt);
    if (date !== (form.base_date ?? "") || time !== (form.base_time ?? ""))
      return { ok: false, codes: ["recepcion.cambio"] };
    // The policy reaches a received reception only for a statement that says what it does (receptions_writers_change).
    await db.$executeRaw`SELECT set_config('app.estimating', 'on', true)`;
    const { count } = await db.reception.updateMany({
      where: { id, status: "received", promisedAt: r.promisedAt },
      data: { promisedAt: estimate.at },
    });
    if (count !== 1) return { ok: false, codes: [await whyNotNow(db, id)] };
    return { ok: true };
  });
  return save.catch(laterRefusal);
}

/** Voids a received reception with its reason (R12, F2-H2): the owner's and the admin's; its number stays, never used again. */
export async function voidReception(
  ctx: ShopContext,
  id: string,
  form: Form,
): Promise<Answer> {
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["recepcion.no-esta"] };
  const reason = trimmed(form.reason).replace(/\r\n/g, "\n");
  const codes = !reason
    ? ["reason"]
    : length(reason) > VOID_REASON_MAX
      ? ["reason.largo"]
      : [];
  return withShop(ctx, async (db, me): Promise<Answer> => {
    assertCan(me.role, { action: "voidReception" });
    const r = await db.reception.findFirst({
      where: { id },
      select: {
        status: true,
        customer: { select: { erasedAt: true } },
        order: { select: { state: true } },
      },
    });
    if (!r || r.status === "draft")
      return { ok: false, codes: ["recepcion.no-esta"] };
    if (r.status === "voided")
      return { ok: false, codes: ["recepcion.anulada"] };
    // An erased customer's reception takes no new free text, a reason included (R16, F2-H3).
    if (r.customer.erasedAt) return { ok: false, codes: ["cliente.borrado"] };
    // The vehicle left: the visit happened (docs/f3.md, R8).
    if (r.order?.state === "entregado")
      return { ok: false, codes: ["orden.entregada"] };
    if (codes.length) return { ok: false, codes };
    await db.$executeRaw`SELECT set_config('app.correcting', 'on', true)`;
    const { count } = await db.reception.updateMany({
      where: { id, status: "received" },
      data: { status: "voided", voidReason: reason },
    });
    if (count !== 1) return { ok: false, codes: [await whyNotNow(db, id)] };
    return { ok: true };
  }).catch(laterRefusal);
}

/** A received or voided reception as recorded (F2-H, F2-H2): every member's (R12), its corrections, why this person may not correct it (null: may) and whether they may void it; contacts only for the roles that see them. */
export async function receptionById(
  ctx: ShopContext,
  id: string,
  now = new Date(),
) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(
    ctx,
    async (db, me) => {
      const r = await db.reception.findFirst({
        where: { id, status: { in: ["received", "voided"] } },
        select: {
          id: true,
          status: true,
          revision: true,
          number: true,
          voidedAt: true,
          voidedBy: true,
          voidReason: true,
          corrections: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              part: true,
              before: true,
              after: true,
              actorId: true,
              createdAt: true,
            },
          },
          receivedAt: true,
          promisedAt: true,
          estimates: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              actorId: true,
              createdAt: true,
              estimatedAt: true,
            },
          },
          acceptedVia: true,
          acceptedBy: true,
          acceptedStaffId: true,
          acceptedAt: true,
          termsVersion: true,
          termsText: true,
          noticeVersion: true,
          plateSnapshot: true,
          customerSnapshot: true,
          broughtByName: true,
          reported: true,
          odometerKm: true,
          odometerUnreadable: true,
          fuel: true,
          fuelUnreadable: true,
          damageDrawing: true,
          damages: true,
          belongings: true,
          belongingsNote: true,
          photosNoneReason: true,
          photos: {
            select: photoSelect,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          },
          vehicle: { select: vehicleSelect },
          customerId: true,
          order: { select: { id: true, state: true } },
        },
      });
      if (!r || r.number === null || !r.receivedAt) return null;
      // The marks on the drawing they were made on, as received.
      const drawing: Drawing =
        r.damageDrawing && Object.hasOwn(DRAWINGS, r.damageDrawing)
          ? (r.damageDrawing as Drawing)
          : drawingOf(r.vehicle.type);
      const seesContacts = can(me.role, { action: "viewCustomerContacts" });
      // An erased customer's words, kept for the owner and the admin until the reception is 12 months old (R16).
      const kept =
        r.customerSnapshot === null && can(me.role, { action: "readEvidence" })
          ? await db.receptionEvidence.findFirst({
              where: { receptionId: id },
              select: {
                keptUntil: true,
                reported: true,
                belongings: true,
                belongingsNote: true,
                damages: true,
                acceptedBy: true,
                acceptedEmail: true,
                photosNoneReason: true,
                corrections: true,
              },
            })
          : null;
      // Each correction's words as they were, kept with the evidence (F2-I2): the text the customer accepted is its first «before».
      const keptWords = new Map(
        (Array.isArray(kept?.corrections) ? kept.corrections : []).flatMap(
          (w) =>
            w && typeof w === "object" && "id" in w && typeof w.id === "string"
              ? [
                  [
                    w.id,
                    w as {
                      before?: Prisma.JsonValue;
                      after?: Prisma.JsonValue;
                    },
                  ] as const,
                ]
              : [],
        ),
      );
      const names = await namesOf(db, [
        r.acceptedStaffId,
        r.voidedBy,
        ...r.corrections.map((c) => c.actorId),
        ...r.estimates.map((e) => e.actorId),
      ]);
      // Who brought it's phone, and the email a link's code went to (F2-J4): contacts (R12).
      const brought = seesContacts
        ? await db.$queryRaw<
            { brought_by_phone: string | null; accepted_email: string | null }[]
          >`
            SELECT brought_by_phone, accepted_email FROM app.reception_contacts(ARRAY[${id}]::uuid[])`
        : [];
      const phones =
        seesContacts && r.corrections.some((c) => c.part === "brought_by")
          ? await db.$queryRaw<
              {
                correction: string;
                phone_before: string | null;
                phone_after: string | null;
              }[]
            >`SELECT correction, phone_before, phone_after FROM app.correction_contacts(ARRAY[${id}]::uuid[])`
          : [];
      const phonesOf = new Map(
        phones.map((p) => [
          p.correction,
          { before: p.phone_before, after: p.phone_after },
        ]),
      );
      // Who did it: one who left the shop has no name.
      const who = (person: string | null) =>
        person ? (names.get(person) ?? null) : null;
      const vehicle = vehicleOf(r.vehicle);
      const received = r.status === "received";
      // Why this person may not void it now: voided, a role that does not, its customer erased, or its vehicle delivered (R12, R16; docs/f3.md, R8).
      const voidClosed = !received
        ? ("anulada" as const)
        : !can(me.role, { action: "voidReception" })
          ? ("rol" as const)
          : r.customerSnapshot === null
            ? ("borrado" as const)
            : r.order?.state === "entregado"
              ? ("entregada" as const)
              : null;
      return {
        id: r.id,
        // Its work order (docs/f3.md); none when voided before there were orders.
        order: r.order,
        revision: r.revision,
        number: r.number,
        voided:
          r.status === "voided" && r.voidedAt
            ? { at: r.voidedAt, by: who(r.voidedBy), reason: r.voidReason }
            : null,
        corrections: r.corrections.map((c) => ({
          id: c.id,
          part: c.part as Part,
          before: keptWords.get(c.id)?.before ?? c.before,
          after: keptWords.get(c.id)?.after ?? c.after,
          phones: seesContacts ? (phonesOf.get(c.id) ?? null) : null,
          by: who(c.actorId),
          actorId: c.actorId,
          at: c.createdAt,
        })),
        correctionClosed: !received
          ? ("anulada" as const)
          : me.role === "mechanic"
            ? ("rol" as const)
            : !mayCorrect(me.role, r.receivedAt, now)
              ? ("plazo" as const)
              : r.customerSnapshot === null
                ? ("borrado" as const)
                : null,
        voidClosed,
        canVoid: voidClosed === null,
        erased: r.customerSnapshot === null,
        // The erased customer's words are kept, out of this role's sight (R16): the page says so, never «Nada anotado».
        restricted:
          r.customerSnapshot === null &&
          !can(me.role, { action: "readEvidence" }) &&
          yearOn(r.receivedAt) > now,
        receivedAt: r.receivedAt,
        // The estimated date (F2-J3): none until set; each one set, newest first, with who and when.
        promisedAt: r.promisedAt,
        estimates: r.estimates.map((e) => ({
          id: e.id,
          at: e.estimatedAt,
          by: who(e.actorId),
          actorId: e.actorId,
          setAt: e.createdAt,
        })),
        // Why this person may not set it: voided, a role that does not receive, or its customer erased (F2-K2).
        estimateClosed: !received
          ? ("anulada" as const)
          : !can(me.role, { action: "receiveVehicles" })
            ? ("rol" as const)
            : r.customerSnapshot === null
              ? ("borrado" as const)
              : null,
        accepted: {
          via: r.acceptedVia,
          by: kept?.acceptedBy ?? r.acceptedBy,
          staff: (r.acceptedStaffId && names.get(r.acceptedStaffId)) ?? null,
          at: r.acceptedAt,
          // The email the link's code went to (F2-J4), for the roles that see contacts; kept as evidence after an erasure (R16).
          email: kept?.acceptedEmail ?? brought[0]?.accepted_email ?? null,
          // Received for the customer to accept through the link, not yet (F2-J3).
          pending: r.acceptedVia === "link" && r.acceptedAt === null,
          version: r.termsVersion ?? "",
          text: r.termsText ?? "",
          // The privacy notice in force then; none on those accepted before F2-K2.
          notice: r.noticeVersion,
        },
        // The plate as received; the vehicle's line as it is now.
        vehicle: { ...vehicle, plate: r.plateSnapshot ?? vehicle.plate },
        // The customer as received (R18): an erasure empties the copy (R16).
        owner: { id: r.customerId, ...ownerAsReceived(r.customerSnapshot) },
        broughtByName: r.broughtByName,
        broughtByPhone: brought[0]?.brought_by_phone ?? null,
        reported: kept?.reported ?? r.reported,
        odometerKm: r.odometerKm,
        odometerUnreadable: r.odometerUnreadable,
        fuel: r.fuel,
        fuelUnreadable: r.fuelUnreadable,
        drawing,
        damages: storedDamages(kept?.damages ?? r.damages, drawing),
        belongings: storedBelongings(kept?.belongings ?? r.belongings),
        belongingsNote: kept?.belongingsNote ?? r.belongingsNote,
        // The database shows each role the photos it may see (R12, R16: app.photo_seen).
        photos: r.photos,
        photosNoneReason: kept?.photosNoneReason ?? r.photosNoneReason,
        keptUntil: kept?.keptUntil ?? null,
      };
    },
    { snapshot: true },
  );
}

type Typed = Partial<Record<StepField, string>>;
// The database's own limits on a copy (reception_conflicts_typed).
const TYPED_MAX = {
  broughtByName: BROUGHT_BY_MAX,
  broughtByPhone: 40,
  reported: REPORTED_MAX,
  odometer: 20,
  odometerUnreadable: 1,
  fuel: 1,
  fuelUnreadable: 1,
  damages: 12_000,
  belongings: 2000,
  belongingsNote: BELONGINGS_NOTE_MAX,
  photosNone: 1,
  photosNoneReason: PHOTOS_REASON_MAX,
} as const;
// The lists go as one value, whole or not at all: a cut one would be none.
const LISTS: Partial<Record<StepField, (form: Form) => string>> = {
  damages: (form) => damagesText(typedDamages(form)),
  belongings: (form) => belongingsText(typedBelongings(form)),
};

/** Keeps what a save without scripts typed when another save came first, for the conflict's page (F2-F2). */
export async function keepConflict(
  ctx: ShopContext,
  id: string,
  step: FormStep,
  form: Form,
) {
  const typed: Typed = {};
  for (const f of STEP_FIELDS[step]) {
    // The damages with the notes typed alone beside them, which are no mark.
    const list = f === "damages" ? keptDamages : LISTS[f];
    const sent = list ? list(form) : form[f];
    const v = [...(sent ?? "")].slice(0, TYPED_MAX[f]).join("");
    if (v && (!list || v === sent)) typed[f] = v;
  }
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    await db.$executeRaw`
      INSERT INTO reception_conflicts (shop_id, reception_id, step, typed)
      VALUES (app.shop_id(), ${id}::uuid, ${step}, ${JSON.stringify(typed)}::jsonb)
      ON CONFLICT (reception_id, profile_id)
      DO UPDATE SET step = EXCLUDED.step, typed = EXCLUDED.typed`;
  });
}

/** This person's copy of what they typed on a draft, or null. */
export async function conflictOf(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const c = await db.receptionConflict.findFirst({
      where: { receptionId: id },
      select: { step: true, typed: true },
    });
    if (!c) return null;
    const typed = (c.typed ?? {}) as Record<string, unknown>;
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(typed))
      if (typeof v === "string") values[k] = v;
    if (values.damages === undefined) return { step: c.step, typed: values };
    const { damages, notes } = keptFrom(values.damages);
    return { step: c.step, typed: { ...values, damages }, notes };
  });
}

/** Drops this person's copy: «Usar lo de …» without scripts. */
export async function dropConflict(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return;
  await withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    await db.receptionConflict.deleteMany({ where: { receptionId: id } });
  });
}

/** The names of the shop's people who receive: who is shown on a reception with someone else (presence carries ids only). */
export async function receivers(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "receiveVehicles" });
    const rows = await db.membership.findMany({
      where: { role: { in: ["owner", "admin", "reception"] } },
      select: { profileId: true, profile: { select: { name: true } } },
    });
    return Object.fromEntries(
      rows.map((r) => [r.profileId, r.profile.name ?? "Alguien"]),
    );
  });
}
